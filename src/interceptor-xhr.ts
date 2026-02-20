import type { SDKConfig, RawRequestData } from './types.ts';
import { isBlocked } from './blocklist.ts';

export interface XHRInterceptorHandle {
  restore: () => void;
}

interface XHRState {
  method: string;
  url: string;
  startTime: number;
  requestHeaders: Record<string, string>;
  requestBody: string | null;
  requestContentType: string;
}

export function installXHRInterceptor(
  config: SDKConfig,
  onCapture: (raw: RawRequestData) => Promise<void>
): XHRInterceptorHandle {
  const stateMap = new WeakMap<XMLHttpRequest, XHRState>();

  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;
  const originalSend = XMLHttpRequest.prototype.send;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (XMLHttpRequest.prototype as any).open = function (
    method: string,
    url: string | URL,
    ...rest: unknown[]
  ): void {
    const rawUrl = url instanceof URL ? url.toString() : String(url);
    let normalizedUrl = rawUrl;
    try {
      normalizedUrl = new URL(rawUrl, window.location.href).toString();
    } catch {
      // keep as-is
    }

    stateMap.set(this as XMLHttpRequest, {
      method: method.toUpperCase(),
      url: normalizedUrl,
      startTime: 0,
      requestHeaders: {},
      requestBody: null,
      requestContentType: '',
    });

    // @ts-expect-error — forwarding unknown rest args
    return originalOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.setRequestHeader = function (
    name: string,
    value: string
  ): void {
    const state = stateMap.get(this);
    if (state !== undefined) {
      const lname = name.toLowerCase();
      state.requestHeaders[lname] = value;
      if (lname === 'content-type') {
        state.requestContentType = value;
      }
    }
    return originalSetRequestHeader.call(this, name, value);
  };

  XMLHttpRequest.prototype.send = function (
    body?: Document | XMLHttpRequestBodyInit | null
  ): void {
    const state = stateMap.get(this);

    if (state === undefined || isBlocked(state.url, config.endpoint)) {
      return originalSend.call(this, body);
    }

    state.startTime = Date.now();

    if (body !== undefined && body !== null && !(body instanceof Document)) {
      if (typeof body === 'string') {
        state.requestBody = body;
      } else if (body instanceof URLSearchParams) {
        state.requestBody = body.toString();
        if (!state.requestContentType) {
          state.requestContentType = 'application/x-www-form-urlencoded';
        }
      } else {
        // FormData, ArrayBuffer, Blob → binary
        state.requestBody = null;
        if (!state.requestContentType) {
          state.requestContentType = 'application/octet-stream';
        }
      }
    }

    this.addEventListener('readystatechange', () => {
      if (this.readyState !== 4) return; // 4 === XMLHttpRequest.DONE

      const duration = Date.now() - state.startTime;

      void (async () => {
        try {
          const responseHeaders: Record<string, string> = {};
          const rawHeaders = this.getAllResponseHeaders();
          for (const line of rawHeaders.split('\r\n')) {
            const colonIdx = line.indexOf(': ');
            if (colonIdx > 0) {
              const key = line.slice(0, colonIdx).toLowerCase();
              const value = line.slice(colonIdx + 2);
              responseHeaders[key] = value;
            }
          }

          const responseContentType = responseHeaders['content-type'] ?? '';
          const responseBody =
            this.responseType === '' || this.responseType === 'text'
              ? this.responseText
              : null;

          const raw: RawRequestData = {
            method: state.method,
            url: state.url,
            requestHeaders: state.requestHeaders,
            requestBody: state.requestBody,
            requestContentType: state.requestContentType,
            responseStatus: this.status,
            responseHeaders,
            responseBody,
            responseContentType,
            timestamp: state.startTime,
            duration,
          };

          await onCapture(raw);
        } catch {
          if (config.debug === true) {
            console.error('[dev-tools-observer] Error capturing XHR request');
          }
        }
      })();
    });

    return originalSend.call(this, body);
  };

  return {
    restore() {
      XMLHttpRequest.prototype.open = originalOpen;
      XMLHttpRequest.prototype.setRequestHeader = originalSetRequestHeader;
      XMLHttpRequest.prototype.send = originalSend;
    },
  };
}
