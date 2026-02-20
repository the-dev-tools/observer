import type { EventBatch, SDKConfig } from './types.ts';

async function gzipString(input: string): Promise<ArrayBuffer | null> {
  if (typeof CompressionStream === 'undefined') return null;

  try {
    const encoder = new TextEncoder();
    const data = encoder.encode(input);
    const cs = new CompressionStream('gzip');
    const writer = cs.writable.getWriter();
    const reader = cs.readable.getReader();

    await writer.write(data);
    await writer.close();

    const chunks: Uint8Array[] = [];
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      chunks.push(result.value);
    }

    const totalLength = chunks.reduce((acc, chunk) => acc + chunk.length, 0);
    const output = new Uint8Array(totalLength);
    let offset = 0;
    for (const chunk of chunks) {
      output.set(chunk, offset);
      offset += chunk.length;
    }
    return output.buffer;
  } catch {
    return null;
  }
}

export async function sendBatch(
  batch: EventBatch,
  config: SDKConfig,
  originalFetch: typeof fetch
): Promise<void> {
  const json = JSON.stringify(batch);
  const compressed = await gzipString(json);

  const payload =
    compressed !== null
      ? new Blob([compressed], { type: 'application/json' })
      : new Blob([json], { type: 'application/json' });

  // Primary: sendBeacon — non-blocking, survives page unload.
  // sendBeacon doesn't support custom headers so orgId goes in the query string.
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.sendBeacon === 'function'
  ) {
    const beaconUrl =
      config.orgId !== undefined
        ? `${config.endpoint}?orgId=${encodeURIComponent(config.orgId)}`
        : config.endpoint;
    const sent = navigator.sendBeacon(beaconUrl, payload);
    if (sent) return;
  }

  // Fallback: fetch with keepalive
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (compressed !== null) headers['Content-Encoding'] = 'gzip';
    if (config.orgId !== undefined) headers['X-Org-Id'] = config.orgId;

    await originalFetch(config.endpoint, {
      method: 'POST',
      keepalive: true,
      headers,
      body: compressed !== null ? compressed : json,
    });
  } catch (err) {
    if (config.debug === true) {
      console.error('[dev-tools-observer] Failed to send batch:', err);
    }
  }
}
