import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { installFetchInterceptor } from '../src/interceptor-fetch.ts';
import type { RawRequestData, SDKConfig } from '../src/types.ts';

const config: SDKConfig = {
  endpoint: 'https://devtools.server.com/events',
  debug: false,
};

describe('installFetchInterceptor', () => {
  let originalFetch: typeof fetch;
  let handle: ReturnType<typeof installFetchInterceptor>;

  beforeEach(() => {
    originalFetch = window.fetch;
  });

  afterEach(() => {
    handle?.restore();
    window.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('replaces window.fetch', () => {
    const onCapture = vi.fn().mockResolvedValue(undefined);
    handle = installFetchInterceptor(config, onCapture);
    expect(window.fetch).not.toBe(originalFetch);
  });

  it('restore() returns window.fetch to original', () => {
    const onCapture = vi.fn().mockResolvedValue(undefined);
    handle = installFetchInterceptor(config, onCapture);
    handle.restore();
    expect(window.fetch).toBe(originalFetch);
  });

  it('calls onCapture for non-blocked requests', async () => {
    const mockResponse = new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse));
    const onCapture = vi.fn().mockResolvedValue(undefined);
    handle = installFetchInterceptor(config, onCapture);

    await window.fetch('https://api.example.com/users');

    // Wait for async background capture
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(onCapture).toHaveBeenCalledOnce();
    const raw = onCapture.mock.calls[0]?.[0] as RawRequestData;
    expect(raw.url).toContain('api.example.com');
    expect(raw.method).toBe('GET');
    expect(raw.responseStatus).toBe(200);
  });

  it('does NOT call onCapture for blocked analytics domains', async () => {
    const mockResponse = new Response('', { status: 200 });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse));
    const onCapture = vi.fn().mockResolvedValue(undefined);
    handle = installFetchInterceptor(config, onCapture);

    await window.fetch('https://www.google-analytics.com/collect');
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(onCapture).not.toHaveBeenCalled();
  });

  it('does NOT call onCapture for the reporting endpoint (anti-recursion)', async () => {
    const mockResponse = new Response('', { status: 200 });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse));
    const onCapture = vi.fn().mockResolvedValue(undefined);
    handle = installFetchInterceptor(config, onCapture);

    await window.fetch('https://devtools.server.com/events');
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(onCapture).not.toHaveBeenCalled();
  });

  it('caller can still read the response body after interception', async () => {
    const body = JSON.stringify({ users: [{ id: 1, name: 'Alice' }] });
    const mockResponse = new Response(body, {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse));
    const onCapture = vi.fn().mockResolvedValue(undefined);
    handle = installFetchInterceptor(config, onCapture);

    const response = await window.fetch('https://api.example.com/users');
    const text = await response.text();

    expect(text).toBe(body);
  });

  it('captures request headers', async () => {
    const mockResponse = new Response('{}', { status: 200 });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse));
    const onCapture = vi.fn().mockResolvedValue(undefined);
    handle = installFetchInterceptor(config, onCapture);

    await window.fetch('https://api.example.com/data', {
      headers: { Authorization: 'Bearer mytoken', 'X-Api-Key': 'abc123' },
    });

    await new Promise((resolve) => setTimeout(resolve, 50));

    const raw = onCapture.mock.calls[0]?.[0] as RawRequestData;
    expect(raw.requestHeaders['authorization']).toBe('Bearer mytoken');
  });

  it('captures request body for POST with JSON', async () => {
    const mockResponse = new Response('{}', { status: 201 });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse));
    const onCapture = vi.fn().mockResolvedValue(undefined);
    handle = installFetchInterceptor(config, onCapture);

    const body = JSON.stringify({ name: 'Alice' });
    await window.fetch('https://api.example.com/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });

    await new Promise((resolve) => setTimeout(resolve, 50));

    const raw = onCapture.mock.calls[0]?.[0] as RawRequestData;
    expect(raw.method).toBe('POST');
    expect(raw.requestBody).toBe(body);
    expect(raw.requestContentType).toContain('application/json');
  });

  it('captures the correct response status code', async () => {
    const mockResponse = new Response('Not Found', { status: 404 });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse));
    const onCapture = vi.fn().mockResolvedValue(undefined);
    handle = installFetchInterceptor(config, onCapture);

    await window.fetch('https://api.example.com/missing');
    await new Promise((resolve) => setTimeout(resolve, 50));

    const raw = onCapture.mock.calls[0]?.[0] as RawRequestData;
    expect(raw.responseStatus).toBe(404);
  });

  it('handles URL object input', async () => {
    const mockResponse = new Response('{}', { status: 200 });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse));
    const onCapture = vi.fn().mockResolvedValue(undefined);
    handle = installFetchInterceptor(config, onCapture);

    await window.fetch(new URL('https://api.example.com/data'));
    await new Promise((resolve) => setTimeout(resolve, 50));

    const raw = onCapture.mock.calls[0]?.[0] as RawRequestData;
    expect(raw.url).toContain('api.example.com');
  });

  it('handles URLSearchParams body', async () => {
    const mockResponse = new Response('{}', { status: 200 });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse));
    const onCapture = vi.fn().mockResolvedValue(undefined);
    handle = installFetchInterceptor(config, onCapture);

    await window.fetch('https://api.example.com/form', {
      method: 'POST',
      body: new URLSearchParams({ name: 'alice', age: '30' }),
    });

    await new Promise((resolve) => setTimeout(resolve, 50));

    const raw = onCapture.mock.calls[0]?.[0] as RawRequestData;
    expect(raw.requestContentType).toContain('application/x-www-form-urlencoded');
    expect(raw.requestBody).toContain('name=alice');
  });

  it('records duration as a non-negative number', async () => {
    const mockResponse = new Response('{}', { status: 200 });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse));
    const onCapture = vi.fn().mockResolvedValue(undefined);
    handle = installFetchInterceptor(config, onCapture);

    await window.fetch('https://api.example.com/data');
    await new Promise((resolve) => setTimeout(resolve, 50));

    const raw = onCapture.mock.calls[0]?.[0] as RawRequestData;
    expect(raw.duration).toBeGreaterThanOrEqual(0);
  });
});
