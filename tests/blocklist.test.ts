import { describe, it, expect } from 'vitest';
import { isBlocked, ANALYTICS_DOMAINS, ANALYTICS_DOMAIN_SUFFIXES } from '../src/blocklist.ts';

const ENDPOINT = 'https://my-devtools-server.com/events';

describe('isBlocked', () => {
  it('blocks google analytics (exact match)', () => {
    expect(isBlocked('https://www.google-analytics.com/collect', ENDPOINT)).toBe(true);
  });

  it('blocks google analytics SSL subdomain', () => {
    expect(isBlocked('https://ssl.google-analytics.com/r/collect', ENDPOINT)).toBe(true);
  });

  it('blocks HotJar by exact domain', () => {
    expect(isBlocked('https://insights.hotjar.com/api/v2/client/sites', ENDPOINT)).toBe(true);
  });

  it('blocks Mixpanel', () => {
    expect(isBlocked('https://api.mixpanel.com/track', ENDPOINT)).toBe(true);
  });

  it('blocks Segment', () => {
    expect(isBlocked('https://api.segment.io/v1/track', ENDPOINT)).toBe(true);
  });

  it('blocks Amplitude', () => {
    expect(isBlocked('https://api.amplitude.com/2/httpapi', ENDPOINT)).toBe(true);
  });

  it('blocks Sentry', () => {
    expect(isBlocked('https://ingest.sentry.io/api/12345/envelope/', ENDPOINT)).toBe(true);
  });

  it('blocks PostHog by suffix', () => {
    expect(isBlocked('https://app.posthog.com/capture/', ENDPOINT)).toBe(true);
  });

  it('blocks Datadog by suffix', () => {
    expect(isBlocked('https://rum.browser-intake-datadoghq.com/api/v2/rum', ENDPOINT)).toBe(true);
  });

  it('blocks the reporting endpoint itself (anti-recursion)', () => {
    expect(isBlocked('https://my-devtools-server.com/other/path', ENDPOINT)).toBe(true);
  });

  it('blocks the reporting endpoint on a different path', () => {
    expect(isBlocked(ENDPOINT, ENDPOINT)).toBe(true);
  });

  it('does not block regular app API calls', () => {
    expect(isBlocked('https://api.myapp.com/users', ENDPOINT)).toBe(false);
  });

  it('does not block localhost', () => {
    expect(isBlocked('http://localhost:3000/api/data', ENDPOINT)).toBe(false);
  });

  it('does not block localhost:3000 when endpoint is localhost:3737', () => {
    const LOCAL_ENDPOINT = 'http://localhost:3737/ingest';
    expect(isBlocked('http://localhost:3000/api/data', LOCAL_ENDPOINT)).toBe(false);
  });

  it('does not block a random HTTPS endpoint', () => {
    expect(isBlocked('https://example.com/api/v1/users', ENDPOINT)).toBe(false);
  });

  it('returns false for invalid URLs', () => {
    expect(isBlocked('not-a-url', ENDPOINT)).toBe(false);
  });

  it('blocks domain by suffix pattern (sub.hotjar.com)', () => {
    expect(isBlocked('https://static.hotjar.com/c/hotjar-123.js', ENDPOINT)).toBe(true);
  });

  it('blocks LaunchDarkly', () => {
    expect(isBlocked('https://events.launchdarkly.com/bulk', ENDPOINT)).toBe(true);
  });

  it('blocks Intercom', () => {
    expect(isBlocked('https://api.intercom.io/events', ENDPOINT)).toBe(true);
  });
});

describe('ANALYTICS_DOMAINS', () => {
  it('is a Set', () => {
    expect(ANALYTICS_DOMAINS).toBeInstanceOf(Set);
  });

  it('contains known analytics domains', () => {
    expect(ANALYTICS_DOMAINS.has('www.google-analytics.com')).toBe(true);
    expect(ANALYTICS_DOMAINS.has('api.mixpanel.com')).toBe(true);
  });
});

describe('ANALYTICS_DOMAIN_SUFFIXES', () => {
  it('is an array', () => {
    expect(Array.isArray(ANALYTICS_DOMAIN_SUFFIXES)).toBe(true);
  });

  it('contains .hotjar.com', () => {
    expect(ANALYTICS_DOMAIN_SUFFIXES).toContain('.hotjar.com');
  });
});
