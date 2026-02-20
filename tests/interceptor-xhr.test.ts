import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { installXHRInterceptor } from '../src/interceptor-xhr.ts';
import type { RawRequestData, SDKConfig } from '../src/types.ts';

const config: SDKConfig = {
  endpoint: 'https://devtools.server.com/events',
  debug: false,
};

/** Capture readystatechange listener from a mocked addEventListener. */
function captureReadystateListener(
  xhr: XMLHttpRequest
): { ref: { current: (() => void) | null } } {
  const ref: { current: (() => void) | null } = { current: null };
  vi.spyOn(xhr, 'addEventListener').mockImplementation(
    (type: string, listener: EventListenerOrEventListenerObject) => {
      if (type === 'readystatechange') {
        ref.current = listener as () => void;
      }
    }
  );
  return { ref };
}

describe('installXHRInterceptor', () => {
  // Save the REAL jsdom prototype methods before any test touches them
  const realOpen = XMLHttpRequest.prototype.open;
  const realSend = XMLHttpRequest.prototype.send;
  const realSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;

  // Before each test, reset to real methods so each test starts clean
  beforeEach(() => {
    XMLHttpRequest.prototype.open = realOpen;
    XMLHttpRequest.prototype.send = realSend;
    XMLHttpRequest.prototype.setRequestHeader = realSetRequestHeader;
    vi.restoreAllMocks();
  });

  afterEach(() => {
    XMLHttpRequest.prototype.open = realOpen;
    XMLHttpRequest.prototype.send = realSend;
    XMLHttpRequest.prototype.setRequestHeader = realSetRequestHeader;
    vi.restoreAllMocks();
  });

  it('patches XMLHttpRequest.prototype methods', () => {
    const onCapture = vi.fn().mockResolvedValue(undefined);
    const handle = installXHRInterceptor(config, onCapture);

    expect(XMLHttpRequest.prototype.open).not.toBe(realOpen);
    expect(XMLHttpRequest.prototype.send).not.toBe(realSend);
    expect(XMLHttpRequest.prototype.setRequestHeader).not.toBe(
      realSetRequestHeader
    );

    handle.restore();
  });

  it('restore() returns all prototype methods to original', () => {
    const onCapture = vi.fn().mockResolvedValue(undefined);
    const handle = installXHRInterceptor(config, onCapture);
    handle.restore();

    expect(XMLHttpRequest.prototype.open).toBe(realOpen);
    expect(XMLHttpRequest.prototype.send).toBe(realSend);
    expect(XMLHttpRequest.prototype.setRequestHeader).toBe(realSetRequestHeader);
  });

  it('calls onCapture when XHR completes (simulated readystatechange)', async () => {
    const onCapture = vi.fn().mockResolvedValue(undefined);

    // Replace prototype methods with no-ops so no real network call happens
    XMLHttpRequest.prototype.open = vi.fn() as typeof XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.send = vi.fn() as typeof XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.setRequestHeader = vi.fn() as typeof XMLHttpRequest.prototype.setRequestHeader;

    const handle = installXHRInterceptor(config, onCapture);

    const xhr = new XMLHttpRequest();
    const { ref } = captureReadystateListener(xhr);

    vi.spyOn(xhr, 'getAllResponseHeaders').mockReturnValue(
      'content-type: application/json\r\n'
    );

    xhr.open('GET', 'https://api.example.com/users');
    xhr.setRequestHeader('Authorization', 'Bearer tok');
    xhr.send();

    // Simulate readyState 4 on the instance
    Object.defineProperty(xhr, 'readyState', { value: 4, configurable: true });
    Object.defineProperty(xhr, 'status', { value: 200, configurable: true });
    Object.defineProperty(xhr, 'responseText', {
      value: '{"ok":true}',
      configurable: true,
    });
    Object.defineProperty(xhr, 'responseType', {
      value: '',
      configurable: true,
    });

    // Fire the captured listener (copy to const so TypeScript can narrow safely)
    const fn = ref.current;
    if (fn !== null) fn();

    await new Promise((resolve) => setTimeout(resolve, 100));

    handle.restore();

    expect(onCapture).toHaveBeenCalledOnce();
    const raw = onCapture.mock.calls[0]?.[0] as RawRequestData;
    expect(raw.method).toBe('GET');
    expect(raw.url).toContain('api.example.com');
    expect(raw.responseStatus).toBe(200);
    expect(raw.requestHeaders['authorization']).toBe('Bearer tok');
  });

  it('does NOT call onCapture for blocked domains', async () => {
    const onCapture = vi.fn().mockResolvedValue(undefined);

    XMLHttpRequest.prototype.open = vi.fn() as typeof XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.send = vi.fn() as typeof XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.setRequestHeader = vi.fn() as typeof XMLHttpRequest.prototype.setRequestHeader;

    const handle = installXHRInterceptor(config, onCapture);

    const xhr = new XMLHttpRequest();
    xhr.open('GET', 'https://www.google-analytics.com/collect');
    xhr.send();

    await new Promise((resolve) => setTimeout(resolve, 50));

    handle.restore();
    expect(onCapture).not.toHaveBeenCalled();
  });

  it('does NOT call onCapture for the reporting endpoint', async () => {
    const onCapture = vi.fn().mockResolvedValue(undefined);

    XMLHttpRequest.prototype.open = vi.fn() as typeof XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.send = vi.fn() as typeof XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.setRequestHeader = vi.fn() as typeof XMLHttpRequest.prototype.setRequestHeader;

    const handle = installXHRInterceptor(config, onCapture);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', 'https://devtools.server.com/events');
    xhr.send('{}');

    await new Promise((resolve) => setTimeout(resolve, 50));

    handle.restore();
    expect(onCapture).not.toHaveBeenCalled();
  });

  it('captures POST body as string', async () => {
    const onCapture = vi.fn().mockResolvedValue(undefined);

    XMLHttpRequest.prototype.open = vi.fn() as typeof XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.send = vi.fn() as typeof XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.setRequestHeader = vi.fn() as typeof XMLHttpRequest.prototype.setRequestHeader;

    const handle = installXHRInterceptor(config, onCapture);

    const xhr = new XMLHttpRequest();
    const { ref } = captureReadystateListener(xhr);
    vi.spyOn(xhr, 'getAllResponseHeaders').mockReturnValue('');

    xhr.open('POST', 'https://api.example.com/users');
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.send(JSON.stringify({ name: 'Alice' }));

    Object.defineProperty(xhr, 'readyState', { value: 4, configurable: true });
    Object.defineProperty(xhr, 'status', { value: 201, configurable: true });
    Object.defineProperty(xhr, 'responseText', {
      value: '{}',
      configurable: true,
    });
    Object.defineProperty(xhr, 'responseType', {
      value: '',
      configurable: true,
    });

    const fn = ref.current;
    if (fn !== null) fn();

    await new Promise((resolve) => setTimeout(resolve, 100));

    handle.restore();

    const raw = onCapture.mock.calls[0]?.[0] as RawRequestData;
    expect(raw.method).toBe('POST');
    expect(raw.requestBody).toContain('Alice');
    expect(raw.requestContentType).toContain('application/json');
  });

  it('captures URLSearchParams body', async () => {
    const onCapture = vi.fn().mockResolvedValue(undefined);

    XMLHttpRequest.prototype.open = vi.fn() as typeof XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.send = vi.fn() as typeof XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.setRequestHeader = vi.fn() as typeof XMLHttpRequest.prototype.setRequestHeader;

    const handle = installXHRInterceptor(config, onCapture);

    const xhr = new XMLHttpRequest();
    const { ref } = captureReadystateListener(xhr);
    vi.spyOn(xhr, 'getAllResponseHeaders').mockReturnValue('');

    xhr.open('POST', 'https://api.example.com/form');
    xhr.send(new URLSearchParams({ name: 'alice' }));

    Object.defineProperty(xhr, 'readyState', { value: 4, configurable: true });
    Object.defineProperty(xhr, 'status', { value: 200, configurable: true });
    Object.defineProperty(xhr, 'responseText', {
      value: '{}',
      configurable: true,
    });
    Object.defineProperty(xhr, 'responseType', {
      value: '',
      configurable: true,
    });

    const fn = ref.current;
    if (fn !== null) fn();

    await new Promise((resolve) => setTimeout(resolve, 100));

    handle.restore();

    const raw = onCapture.mock.calls[0]?.[0] as RawRequestData;
    expect(raw.requestBody).toContain('name=alice');
    expect(raw.requestContentType).toBe('application/x-www-form-urlencoded');
  });
});
