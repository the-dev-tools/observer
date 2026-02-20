export const ANALYTICS_DOMAINS: Set<string> = new Set([
  // Google Analytics
  'www.google-analytics.com',
  'google-analytics.com',
  'analytics.google.com',
  'ssl.google-analytics.com',
  // Google Tag Manager
  'www.googletagmanager.com',
  'googletagmanager.com',
  // HotJar
  'insights.hotjar.com',
  'static.hotjar.com',
  'script.hotjar.com',
  // Mixpanel
  'api.mixpanel.com',
  'cdn.mxpnl.com',
  // Segment
  'api.segment.io',
  'cdn.segment.com',
  'cdn.segment.io',
  'events.segment.com',
  // Amplitude
  'api.amplitude.com',
  'cdn.amplitude.com',
  'api2.amplitude.com',
  // Facebook Pixel
  'www.facebook.com',
  'connect.facebook.net',
  // Intercom
  'api.intercom.io',
  'widget.intercom.io',
  'js.intercomcdn.com',
  'nexus-websocket-a.intercom.io',
  // FullStory
  'rs.fullstory.com',
  'edge.fullstory.com',
  // Heap
  'heapanalytics.com',
  'cdn.heapanalytics.com',
  'api.heapanalytics.com',
  // Datadog RUM
  'rum.browser-intake-datadoghq.com',
  'browser-intake-datadoghq.com',
  // Sentry
  'sentry.io',
  'ingest.sentry.io',
  // LogRocket
  'cdn.logrocket.io',
  'r.lr-ingest.io',
  'events.logrocket.com',
  // Mouseflow
  'cdn.mouseflow.com',
  'mouseflow.com',
  // Microsoft Clarity
  'www.clarity.ms',
  'clarity.ms',
  // Crisp
  'client.crisp.chat',
  'api.crisp.chat',
  // HubSpot
  'js.hs-scripts.com',
  'js.hs-analytics.net',
  'js.hubspot.com',
  'forms.hubspot.com',
  'api.hubspot.com',
  // Customer.io
  'cdp.customer.io',
  'track.customer.io',
  // Pendo
  'cdn.pendo.io',
  'data.pendo.io',
  'app.pendo.io',
  // Optimizely
  'cdn.optimizely.com',
  'logx.optimizely.com',
  // LaunchDarkly
  'events.launchdarkly.com',
  'clientsdk.launchdarkly.com',
  'app.launchdarkly.com',
  // Rudderstack
  'cdn.rudderlabs.com',
  'api.rudderlabs.com',
  // PostHog
  'app.posthog.com',
  'eu.posthog.com',
  // New Relic
  'bam.nr-data.net',
  'js-agent.newrelic.com',
  // Dynatrace
  'js-cdn.dynatrace.com',
  // Cloudflare Web Analytics
  'static.cloudflareinsights.com',
  // Drift
  'js.driftt.com',
  'event.drift.com',
  'api.drift.com',
  // Zendesk
  'ekr.zdassets.com',
  'static.zdassets.com',
]);

export const ANALYTICS_DOMAIN_SUFFIXES: string[] = [
  '.hotjar.com',
  '.google-analytics.com',
  '.googletagmanager.com',
  '.mixpanel.com',
  '.segment.io',
  '.segment.com',
  '.amplitude.com',
  '.fullstory.com',
  '.heapanalytics.com',
  '.datadoghq.com',
  '.sentry.io',
  '.logrocket.io',
  '.logrocket.com',
  '.mouseflow.com',
  '.clarity.ms',
  '.crisp.chat',
  '.hubspot.com',
  '.customer.io',
  '.pendo.io',
  '.optimizely.com',
  '.launchdarkly.com',
  '.rudderlabs.com',
  '.posthog.com',
  '.newrelic.com',
  '.nr-data.net',
  '.dynatrace.com',
  '.cloudflareinsights.com',
  '.drift.com',
  '.driftt.com',
  '.zendesk.com',
  '.zdassets.com',
];

export function isBlocked(url: string, devToolsEndpoint: string): boolean {
  let req: URL;
  try {
    req = new URL(url);
  } catch {
    return false;
  }

  // Block the reporting endpoint origin (anti-recursion),
  // but allow other ports on the same hostname (e.g., localhost:3000 vs localhost:3737).
  try {
    const endpoint = new URL(devToolsEndpoint);
    if (req.origin === endpoint.origin) return true;
  } catch {
    // ignore invalid endpoint
  }

  const hostname = req.hostname;

  if (ANALYTICS_DOMAINS.has(hostname)) return true;

  for (const suffix of ANALYTICS_DOMAIN_SUFFIXES) {
    if (hostname.endsWith(suffix) || hostname === suffix.slice(1)) return true;
  }

  return false;
}
