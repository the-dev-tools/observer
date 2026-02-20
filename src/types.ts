export interface SDKConfig {
  endpoint: string;
  orgId?: string;
  flushInterval?: number;
  debug?: boolean;
}

export interface RawRequestData {
  method: string;
  url: string;
  requestHeaders: Record<string, string>;
  requestBody: string | null;
  requestContentType: string;
  responseStatus: number;
  responseHeaders: Record<string, string>;
  responseBody: string | null;
  responseContentType: string;
  timestamp: number;
  duration: number;
}

export type HashedBody =
  | { type: 'json'; data: unknown }
  | { type: 'form'; data: Record<string, string> }
  | { type: 'text'; data: string }
  | { type: 'binary'; data: null }
  | { type: 'graphql'; data: unknown; operationName: string | undefined };

export interface CapturedRequest {
  method: string;
  protocol: string;
  domain: string;
  path: string;
  queryParams: Record<string, string>;
  pathParams: Record<string, string>;
  requestHeaders: Record<string, string>;
  requestBody: HashedBody | null;
  responseStatus: number;
  responseHeaders: Record<string, string>;
  responseBody: HashedBody | null;
  timestamp: number;
  duration: number;
  graphqlOperationName?: string;
}

export interface QueueEntry {
  data: CapturedRequest;
  count: number;
  dedupeKey: string;
}

export interface EventBatch {
  events: QueueEntry[];
  sentAt: number;
  sdkVersion: string;
}
