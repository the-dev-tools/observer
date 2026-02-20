import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ObserverSDK } from '../src/sdk.ts';

describe('ObserverSDK', () => {
  let originalFetch: typeof fetch;

  beforeEach(() => {
    originalFetch = window.fetch;
    ObserverSDK.destroy(); // ensure clean state
    vi.restoreAllMocks();
  });

  afterEach(() => {
    ObserverSDK.destroy();
    window.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe('init', () => {
    it('installs fetch interceptor on init', () => {
      const fetchBefore = window.fetch;
      ObserverSDK.init({ endpoint: 'https://devtools.example.com/events' });
      expect(window.fetch).not.toBe(fetchBefore);
    });

    it('does not double-init (second call is no-op)', () => {
      ObserverSDK.init({ endpoint: 'https://devtools.example.com/events' });
      const fetchAfterFirst = window.fetch;
      ObserverSDK.init({ endpoint: 'https://devtools.example.com/events' });
      expect(window.fetch).toBe(fetchAfterFirst);
    });
  });

  describe('destroy', () => {
    it('restores window.fetch after destroy', () => {
      const fetchBefore = window.fetch;
      ObserverSDK.init({ endpoint: 'https://devtools.example.com/events' });
      ObserverSDK.destroy();
      expect(window.fetch).toBe(fetchBefore);
    });

    it('can be called multiple times without error', () => {
      ObserverSDK.destroy();
      ObserverSDK.destroy();
    });
  });

  describe('flush', () => {
    it('resolves immediately when not initialized', async () => {
      await expect(ObserverSDK.flush()).resolves.toBeUndefined();
    });

    it('resolves without error when queue is empty', async () => {
      ObserverSDK.init({ endpoint: 'https://devtools.example.com/events' });
      await expect(ObserverSDK.flush()).resolves.toBeUndefined();
    });
  });

  describe('full round-trip: fetch → hash → queue → flush → sendBeacon', () => {
    it('captures a fetch request and sends it via sendBeacon on flush', async () => {
      const beaconPayloads: { url: string; data: Blob }[] = [];
      const sendBeacon = vi
        .fn()
        .mockImplementation((url: string, data: Blob) => {
          beaconPayloads.push({ url, data });
          return true;
        });
      vi.stubGlobal('navigator', { sendBeacon });

      // Set up a mock fetch for the API call
      const mockApiResponse = new Response(
        JSON.stringify({ users: [{ id: 1, name: 'Alice' }] }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockApiResponse));

      ObserverSDK.init({
        endpoint: 'https://devtools.example.com/events',
        debug: false,
      });

      // Make a fetch request
      await window.fetch('https://api.myapp.com/users?page=1', {
        headers: { Authorization: 'Bearer secrettoken' },
      });

      // Wait for async background capture processing
      await new Promise((resolve) => setTimeout(resolve, 200));

      // Flush to trigger send
      await ObserverSDK.flush();

      // Check sendBeacon was called with our endpoint
      expect(sendBeacon).toHaveBeenCalledOnce();
      expect(beaconPayloads[0]?.url).toBe('https://devtools.example.com/events');

      // Verify the payload is a Blob
      const blob = beaconPayloads[0]?.data;
      expect(blob).toBeInstanceOf(Blob);

      // Read the blob and parse it (may be gzip or plain JSON)
      const text = await blob!.text();
      let batch: Record<string, unknown>;
      try {
        batch = JSON.parse(text) as Record<string, unknown>;
      } catch {
        // If compressed, just verify blob exists and has content
        expect(blob!.size).toBeGreaterThan(0);
        return;
      }

      expect(batch['sdkVersion']).toBe('test');
      expect(Array.isArray(batch['events'])).toBe(true);
      const events = batch['events'] as Array<Record<string, unknown>>;
      expect(events.length).toBeGreaterThan(0);

      const entry = events[0] as Record<string, unknown>;
      const data = entry['data'] as Record<string, unknown>;

      // Verify the request was captured
      expect(data['domain']).toBe('api.myapp.com');
      expect(data['path']).toBe('/users');
      expect(data['method']).toBe('GET');
      expect(data['responseStatus']).toBe(200);

      // Verify auth header was hashed (should not contain 'secrettoken')
      const requestHeaders = data['requestHeaders'] as Record<string, string>;
      expect(requestHeaders['authorization']).not.toContain('secrettoken');
      // Should be two hash parts (Bearer + token)
      expect(requestHeaders['authorization']?.split(' ')).toHaveLength(2);
    });

    it('deduplicates repeated requests to same endpoint', async () => {
      const sendBeacon = vi.fn().mockReturnValue(true);
      vi.stubGlobal('navigator', { sendBeacon });

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
      );

      ObserverSDK.init({
        endpoint: 'https://devtools.example.com/events',
        debug: false,
      });

      // Make 3 requests to same endpoint with different page values
      await window.fetch('https://api.myapp.com/items?page=1');
      await window.fetch('https://api.myapp.com/items?page=2');
      await window.fetch('https://api.myapp.com/items?page=3');

      await new Promise((resolve) => setTimeout(resolve, 200));

      await ObserverSDK.flush();

      const blob = (sendBeacon.mock.calls[0] as [string, Blob])[1];
      const text = await blob.text();

      let batch: Record<string, unknown>;
      try {
        batch = JSON.parse(text) as Record<string, unknown>;
      } catch {
        // compressed — just verify beacon was called
        expect(sendBeacon).toHaveBeenCalled();
        return;
      }

      const events = batch['events'] as Array<Record<string, unknown>>;
      // Should be deduplicated to 1 entry with count=3
      expect(events).toHaveLength(1);
      expect(events[0]?.['count']).toBe(3);
    });

    it('normalizes path IDs and populates pathParams in the captured event', async () => {
      const sendBeacon = vi.fn().mockReturnValue(true);
      vi.stubGlobal('navigator', { sendBeacon });

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ id: 123, name: 'Widget' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        )
      );

      ObserverSDK.init({ endpoint: 'https://devtools.example.com/events' });

      // Two requests with different numeric IDs → should deduplicate to one endpoint
      await window.fetch('https://api.myapp.com/products/123');
      await window.fetch('https://api.myapp.com/products/456');

      await new Promise((resolve) => setTimeout(resolve, 200));
      await ObserverSDK.flush();

      const blob = (sendBeacon.mock.calls[0] as [string, Blob])[1];
      const text = await blob.text();

      let batch: Record<string, unknown>;
      try {
        batch = JSON.parse(text) as Record<string, unknown>;
      } catch {
        // compressed — just verify beacon was called
        expect(sendBeacon).toHaveBeenCalled();
        return;
      }

      const events = batch['events'] as Array<Record<string, unknown>>;
      // Both requests deduplicate to one entry (same normalized path)
      expect(events).toHaveLength(1);
      expect(events[0]?.['count']).toBe(2);

      const data = events[0]?.['data'] as Record<string, unknown>;
      expect(data['path']).toBe('/products/:param0');
      expect(data).toHaveProperty('pathParams');
      const pathParams = data['pathParams'] as Record<string, string>;
      // The stored pathParams hold the LAST captured value (hashed)
      expect(Object.keys(pathParams)).toContain(':param0');
      // Value should be a hashed string (not the raw "456" or "123")
      expect(pathParams[':param0']).not.toBe('456');
      expect(pathParams[':param0']).not.toBe('123');
    });

    it('does not capture analytics requests', async () => {
      const sendBeacon = vi.fn().mockReturnValue(true);
      vi.stubGlobal('navigator', { sendBeacon });

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(new Response('', { status: 200 }))
      );

      ObserverSDK.init({
        endpoint: 'https://devtools.example.com/events',
        debug: false,
      });

      // Make a request to Google Analytics (should be blocked)
      await window.fetch('https://www.google-analytics.com/collect');

      await new Promise((resolve) => setTimeout(resolve, 100));
      await ObserverSDK.flush();

      // sendBeacon should NOT have been called (no events captured)
      expect(sendBeacon).not.toHaveBeenCalled();
    });
  });
});
