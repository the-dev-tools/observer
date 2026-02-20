// Launches a headed Chrome window with the SDK injected into every page.
// Uses context.route() HTML injection — reliable with system Chrome (addInitScript is not).
//
// Batch delivery uses context.exposeFunction() so data moves over the CDP binding
// channel (Node.js → browser) rather than over the network, bypassing gzip/keepalive issues.
//
// Usage:
//   npm run observe
//   DT_ENDPOINT=http://localhost:3737/ingest DT_FLUSH_MS=5000 npm run observe

import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SDK_PATH = join(__dirname, '../dist/index.global.js');
const ENDPOINT = process.env.DT_ENDPOINT ?? 'http://localhost:3737/ingest';
const FLUSH_MS = Number(process.env.DT_FLUSH_MS ?? '5000');
const ORG_ID = process.env.DT_ORG_ID ?? 'default';

const sdkCode = readFileSync(SDK_PATH, 'utf-8');
const sdkInitCode = sdkCode + `\n;
  navigator.sendBeacon = () => false; // safety net
  DevToolsObserver.ObserverSDK.init({
    endpoint: ${JSON.stringify(ENDPOINT)},
    debug: true,
    flushInterval: ${FLUSH_MS},
  });
  // Replace flush with Node.js bridge — skips gzip/keepalive/network entirely
  DevToolsObserver.ObserverSDK.flush = async () => {
    const queue = DevToolsObserver.ObserverSDK.queue;
    if (!queue) return;
    const entries = queue.flush();
    if (entries.length === 0) return;
    try {
      await window.__dtSendBatch(JSON.stringify({ events: entries, sentAt: Date.now(), sdkVersion: '0.1.0' }));
    } catch (err) {
      console.error('[dt-flush] bridge error:', String(err));
    }
  };
  window.__dt_flush = () => DevToolsObserver.ObserverSDK.flush();
`;

const browser = await chromium.launch({ headless: false, channel: 'chrome' });
const context = await browser.newContext({ bypassCSP: true, serviceWorkers: 'block' });

await context.exposeFunction('__dtSendBatch', async (jsonStr) => {
  const ts = new Date().toISOString().slice(11, 23);
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Org-Id': ORG_ID },
      body: jsonStr,
    });
    console.log(`[${ts}] batch → ${res.status}`);
    return res.status;
  } catch (err) {
    console.error(`[${ts}] forward failed:`, err);
    return 0;
  }
});

await context.route('**', async (route) => {
  const req = route.request();
  if (req.resourceType() === 'document') {
    try {
      const response = await route.fetch();
      const ct = response.headers()['content-type'] ?? '';
      if (ct.includes('text/html')) {
        let html = await response.text();
        const tag = `<script>${sdkInitCode}</script>`;
        html = html.includes('</head>')
          ? html.replace('</head>', `${tag}</head>`)
          : tag + html;
        const headers = { ...response.headers() };
        delete headers['content-encoding'];
        await route.fulfill({ response, body: html, headers });
        return;
      }
      await route.fulfill({ response });
    } catch {
      await route.continue();
    }
    return;
  }
  await route.continue();
});

const page = await context.newPage();
page.on('console', (msg) => {
  const ts = new Date().toISOString().slice(11, 23);
  console.log(`[browser ${ts}] ${msg.text()}`);
});
page.on('pageerror', (err) => console.error('[browser ERROR]', err.message));
await page.goto('about:blank');

console.log('\n[dt-observer] Browser ready — navigate to your app.');
console.log(`[dt-observer]  Endpoint : ${ENDPOINT}`);
console.log(`[dt-observer]  Flush    : every ${FLUSH_MS / 1000}s`);
console.log(`[dt-observer]  Org      : ${ORG_ID}`);
console.log('[dt-observer]  Close the browser window to exit.\n');

await new Promise((resolve) => browser.on('disconnected', resolve));
