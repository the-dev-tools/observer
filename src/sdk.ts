import type {
  SDKConfig,
  CapturedRequest,
  EventBatch,
  RawRequestData,
} from './types.ts';
import { EventQueue } from './queue.ts';
import {
  installFetchInterceptor,
  type FetchInterceptorHandle,
} from './interceptor-fetch.ts';
import {
  installXHRInterceptor,
  type XHRInterceptorHandle,
} from './interceptor-xhr.ts';
import { sendBatch } from './sender.ts';
import { parseUrl } from './url-parser.ts';
import {
  hashRecord,
  hashQueryParams,
  hashBody,
  clearHashCache,
} from './hasher.ts';

declare const __SDK_VERSION__: string;

const DEFAULT_FLUSH_INTERVAL = 5000;

export class ObserverSDK {
  private static config: SDKConfig | null = null;
  private static queue: EventQueue | null = null;
  private static fetchHandle: FetchInterceptorHandle | null = null;
  private static xhrHandle: XHRInterceptorHandle | null = null;
  private static timer: ReturnType<typeof setInterval> | null = null;
  private static originalFetch: typeof fetch | null = null;

  static init(config: SDKConfig): void {
    if (ObserverSDK.config !== null) {
      if (config.debug === true) {
        console.warn('[dev-tools-observer] Already initialized');
      }
      return;
    }

    ObserverSDK.config = {
      flushInterval: DEFAULT_FLUSH_INTERVAL,
      debug: false,
      ...config,
    };

    // Save original fetch before installing the interceptor
    ObserverSDK.originalFetch = window.fetch.bind(window);
    ObserverSDK.queue = new EventQueue();

    const cfg = ObserverSDK.config;
    const onCapture = (raw: RawRequestData): Promise<void> =>
      ObserverSDK.onCapture(raw);

    ObserverSDK.fetchHandle = installFetchInterceptor(cfg, onCapture);
    ObserverSDK.xhrHandle = installXHRInterceptor(cfg, onCapture);

    ObserverSDK.timer = setInterval(
      () => void ObserverSDK.flush(),
      cfg.flushInterval ?? DEFAULT_FLUSH_INTERVAL
    );
  }

  private static async onCapture(raw: RawRequestData): Promise<void> {
    const config = ObserverSDK.config;
    const queue = ObserverSDK.queue;
    if (config === null || queue === null) return;

    const parsed = parseUrl(raw.url, window.location.href);
    if (parsed === null) return;

    try {
      const [
        hashedQueryParams,
        hashedPathParams,
        hashedRequestHeaders,
        hashedResponseHeaders,
        hashedRequestBody,
        hashedResponseBody,
      ] = await Promise.all([
        hashQueryParams(parsed.rawQueryParams),
        hashRecord(parsed.rawPathParams),
        hashRecord(raw.requestHeaders),
        hashRecord(raw.responseHeaders),
        hashBody(raw.requestBody, raw.requestContentType),
        hashBody(raw.responseBody, raw.responseContentType),
      ]);

      const captured: CapturedRequest = {
        method: raw.method,
        protocol: parsed.protocol,
        domain: parsed.domain,
        path: parsed.path,
        queryParams: hashedQueryParams,
        pathParams: hashedPathParams,
        requestHeaders: hashedRequestHeaders,
        requestBody: hashedRequestBody,
        responseStatus: raw.responseStatus,
        responseHeaders: hashedResponseHeaders,
        responseBody: hashedResponseBody,
        timestamp: raw.timestamp,
        duration: raw.duration,
        ...(hashedRequestBody?.type === 'graphql' && hashedRequestBody.operationName !== undefined
          ? { graphqlOperationName: hashedRequestBody.operationName }
          : {}),
      };

      queue.push(captured);

      if (config.debug === true) {
        console.log('[dev-tools-observer] Captured:', captured);
      }
    } catch (err) {
      if (config.debug === true) {
        console.error('[dev-tools-observer] Error processing request:', err);
      }
    }
  }

  static async flush(): Promise<void> {
    const config = ObserverSDK.config;
    const queue = ObserverSDK.queue;
    const originalFetch = ObserverSDK.originalFetch;

    if (config === null || queue === null || originalFetch === null) return;

    const entries = queue.flush();
    if (entries.length === 0) return;

    const batch: EventBatch = {
      events: entries,
      sentAt: Date.now(),
      sdkVersion: __SDK_VERSION__,
    };

    await sendBatch(batch, config, originalFetch);
  }

  static destroy(): void {
    if (ObserverSDK.timer !== null) {
      clearInterval(ObserverSDK.timer);
      ObserverSDK.timer = null;
    }

    ObserverSDK.fetchHandle?.restore();
    ObserverSDK.xhrHandle?.restore();
    clearHashCache();

    ObserverSDK.config = null;
    ObserverSDK.queue = null;
    ObserverSDK.fetchHandle = null;
    ObserverSDK.xhrHandle = null;
    ObserverSDK.originalFetch = null;
  }
}
