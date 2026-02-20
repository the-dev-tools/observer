import type { HashedBody } from './types.ts';

const hashCache = new Map<string, string>();

export async function sha256(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const buffer = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 16);
}

export async function hashToken(token: string): Promise<string> {
  const cached = hashCache.get(token);
  if (cached !== undefined) return cached;
  const hash = await sha256(token);
  hashCache.set(token, hash);
  return hash;
}

export async function hashSpaceSplit(value: string): Promise<string> {
  const tokens = value.split(' ');
  const hashed = await Promise.all(tokens.map(hashToken));
  return hashed.join(' ');
}

export async function hashRecord(
  record: Record<string, string>
): Promise<Record<string, string>> {
  const entries = await Promise.all(
    Object.entries(record).map(async ([key, value]) => [
      key,
      await hashSpaceSplit(value),
    ])
  );
  return Object.fromEntries(entries) as Record<string, string>;
}

export async function hashQueryParams(
  params: Record<string, string[]>
): Promise<Record<string, string>> {
  const entries = await Promise.all(
    Object.entries(params).map(async ([key, values]) => [
      key,
      await hashToken(values.join(',')),
    ])
  );
  return Object.fromEntries(entries) as Record<string, string>;
}

export async function hashJsonTree(value: unknown): Promise<unknown> {
  if (value === null || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    return hashToken(value);
  }
  if (typeof value === 'number') {
    return hashToken(String(value));
  }
  if (Array.isArray(value)) {
    return Promise.all(value.map(hashJsonTree));
  }
  if (typeof value === 'object') {
    const entries = await Promise.all(
      Object.entries(value as Record<string, unknown>).map(async ([k, v]) => [
        k,
        await hashJsonTree(v),
      ])
    );
    return Object.fromEntries(entries);
  }
  return value;
}

const BINARY_CONTENT_TYPES = new Set([
  'multipart/form-data',
  'application/octet-stream',
  'application/pdf',
  'image/jpeg',
  'image/png',
  'audio/mpeg',
  'video/mp4',
]);

async function parseJsonBody(rawBody: string): Promise<HashedBody> {
  try {
    const parsed: unknown = JSON.parse(rawBody);
    const obj =
      typeof parsed === 'object' && parsed !== null
        ? (parsed as Record<string, unknown>)
        : null;
    const hashed = await hashJsonTree(parsed);
    const operationName =
      typeof obj?.['operationName'] === 'string' ? obj['operationName'] : undefined;
    return typeof obj?.['query'] === 'string'
      ? { type: 'graphql', data: hashed, operationName }
      : { type: 'json', data: hashed };
  } catch {
    return { type: 'text', data: await hashSpaceSplit(rawBody) };
  }
}

export async function hashBody(
  rawBody: string | null,
  contentType: string
): Promise<HashedBody | null> {
  const ct = contentType.toLowerCase().split(';')[0]?.trim() ?? '';

  if (rawBody === null) return BINARY_CONTENT_TYPES.has(ct) ? { type: 'binary', data: null } : null;
  if (ct === 'application/graphql') return { type: 'graphql', data: await hashSpaceSplit(rawBody), operationName: undefined };
  if (ct === 'application/json') return parseJsonBody(rawBody);
  if (ct === 'application/x-www-form-urlencoded') {
    const record: Record<string, string> = {};
    new URLSearchParams(rawBody).forEach((value, key) => { record[key] = value; });
    return { type: 'form', data: await hashRecord(record) };
  }
  if (BINARY_CONTENT_TYPES.has(ct)) return { type: 'binary', data: null };

  return { type: 'text', data: await hashSpaceSplit(rawBody) };
}

export function clearHashCache(): void {
  hashCache.clear();
}
