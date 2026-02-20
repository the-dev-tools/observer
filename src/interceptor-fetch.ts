import type { SDKConfig, RawRequestData } from './types.ts';
import { isBlocked } from './blocklist.ts';

export interface FetchInterceptorHandle {
  restore: () => void;
}

export function installFetchInterceptor(
  config: SDKConfig,
  onCapture: (raw: RawRequestData) => Promise<void>
): FetchInterceptorHandle {
  // Save without bind so restore() returns the identical reference the caller saved
  const originalFetch = window.fetch;

  window.fetch = async function (
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> {
    // Normalize URL string
    let url: string;
    if (input instanceof Request) {
      url = input.url;
    } else if (input instanceof URL) {
      url = input.toString();
    } else {
      url = String(input);
    }

    // Normalize relative URLs
    try {
      url = new URL(url, window.location.href).toString();
    } catch {
      // keep as-is if URL is invalid
    }

    // Passthrough if blocked
    if (isBlocked(url, config.endpoint)) {
      return originalFetch(input, init);
    }

    // Extract method
    let method = 'GET';
    if (input instanceof Request) {
      method = input.method;
    } else if (init?.method !== undefined) {
      method = init.method;
    }

    // Extract request headers
    const requestHeaders: Record<string, string> = {};
    const headersSource =
      input instanceof Request ? input.headers : init?.headers;
    if (headersSource !== undefined && headersSource !== null) {
      if (headersSource instanceof Headers) {
        headersSource.forEach((value, key) => {
          requestHeaders[key.toLowerCase()] = value;
        });
      } else if (Array.isArray(headersSource)) {
        for (const pair of headersSource) {
          if (Array.isArray(pair) && pair.length >= 2) {
            const key = pair[0];
            const value = pair[1];
            if (key !== undefined && value !== undefined) {
              requestHeaders[key.toLowerCase()] = value;
            }
          }
        }
      } else {
        for (const [key, value] of Object.entries(
          headersSource as Record<string, string>
        )) {
          requestHeaders[key.toLowerCase()] = value;
        }
      }
    }

    // Extract request body and content type
    let requestBody: string | null = null;
    let requestContentType = requestHeaders['content-type'] ?? '';

    if (input instanceof Request) {
      const cloned = input.clone();
      requestBody = await cloned.text().catch(() => null);
      if (!requestContentType) {
        requestContentType = input.headers.get('content-type') ?? '';
      }
    } else if (init?.body !== undefined && init.body !== null) {
      const body = init.body;
      if (typeof body === 'string') {
        requestBody = body;
      } else if (body instanceof URLSearchParams) {
        requestBody = body.toString();
        if (!requestContentType) {
          requestContentType = 'application/x-www-form-urlencoded';
        }
      } else if (body instanceof FormData) {
        requestBody = null;
        if (!requestContentType) {
          requestContentType = 'multipart/form-data';
        }
      } else {
        // ArrayBuffer, Blob, ReadableStream → treat as binary
        requestBody = null;
        if (!requestContentType) {
          requestContentType = 'application/octet-stream';
        }
      }
    }

    const startTime = Date.now();
    const response = await originalFetch(input, init);
    const duration = Date.now() - startTime;

    // Clone response to read body without consuming caller's stream
    const responseClone = response.clone();

    // Fire capture async in background — never blocks caller
    void (async () => {
      try {
        const responseBodyText = await responseClone.text().catch(() => null);
        const responseHeaders: Record<string, string> = {};
        response.headers.forEach((value, key) => {
          responseHeaders[key] = value;
        });
        const responseContentType =
          response.headers.get('content-type') ?? '';

        const raw: RawRequestData = {
          method: method.toUpperCase(),
          url,
          requestHeaders,
          requestBody,
          requestContentType,
          responseStatus: response.status,
          responseHeaders,
          responseBody: responseBodyText,
          responseContentType,
          timestamp: startTime,
          duration,
        };

        await onCapture(raw);
      } catch {
        if (config.debug === true) {
          console.error('[dev-tools-observer] Error capturing fetch request');
        }
      }
    })();

    return response;
  };

  return {
    restore() {
      window.fetch = originalFetch;
    },
  };
}
