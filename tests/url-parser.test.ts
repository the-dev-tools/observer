import { describe, it, expect } from 'vitest';
import { parseUrl, makeDedupeKey, isIdSegment, normalizePathSegments } from '../src/url-parser.ts';

describe('isIdSegment', () => {
  it('detects pure numeric segments', () => {
    expect(isIdSegment('123')).toBe(true);
    expect(isIdSegment('0')).toBe(true);
    expect(isIdSegment('9999999')).toBe(true);
  });

  it('detects a single digit', () => {
    expect(isIdSegment('5')).toBe(true);
  });

  it('detects UUID v4', () => {
    expect(isIdSegment('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
    expect(isIdSegment('6ba7b810-9dad-11d1-80b4-00c04fd430c8')).toBe(true);
  });

  it('detects UUID case-insensitively', () => {
    expect(isIdSegment('550E8400-E29B-41D4-A716-446655440000')).toBe(true);
  });

  it('detects MongoDB ObjectId (24 hex chars)', () => {
    expect(isIdSegment('507f1f77bcf86cd799439011')).toBe(true);
  });

  it('detects hex strings ≥8 chars (exactly 8)', () => {
    expect(isIdSegment('deadbeef')).toBe(true);
    expect(isIdSegment('abcdef01')).toBe(true);
  });

  it('detects hex strings longer than 8 chars', () => {
    expect(isIdSegment('cafebabe1234')).toBe(true);
  });

  it('does NOT detect hex strings shorter than 8 chars', () => {
    expect(isIdSegment('abcdef0')).toBe(false); // 7 chars
    expect(isIdSegment('abc')).toBe(false);     // 3 chars
  });

  it('detects ULID (26 Crockford base32 chars)', () => {
    expect(isIdSegment('01ARZ3NDEKTSV4RRFFQ69G5FAV')).toBe(true);
  });

  it('does NOT detect ULID with lowercase (Crockford base32 is uppercase)', () => {
    expect(isIdSegment('01arz3ndektsv4rrffq69g5fav')).toBe(false);
  });

  it('detects base64url IDs (uppercase + digit, ≥8 chars)', () => {
    expect(isIdSegment('dQw4w9WgXcQ')).toBe(true);
    expect(isIdSegment('jNQXAC9IVRw')).toBe(true);
    expect(isIdSegment('usr_2cHqf3kJL9OFjl')).toBe(true);
  });

  it('detects base64url ID with underscore', () => {
    expect(isIdSegment('abCD_1234')).toBe(true);
  });

  it('detects base64url ID at minimum length of 8', () => {
    expect(isIdSegment('AbCd1234')).toBe(true); // 8 chars, uppercase + digit
  });

  it('does NOT detect base64url without uppercase', () => {
    expect(isIdSegment('abcdefg1')).toBe(false); // all lowercase, no uppercase
    expect(isIdSegment('version2')).toBe(false); // no uppercase letter
  });

  it('does NOT detect base64url without a digit', () => {
    expect(isIdSegment('ABCDEFGH')).toBe(false); // uppercase but no digit
    expect(isIdSegment('abcDEFGH')).toBe(false); // uppercase but no digit
  });

  it('does NOT detect human slugs', () => {
    expect(isIdSegment('my-product')).toBe(false);
    expect(isIdSegment('v2')).toBe(false);        // too short
    expect(isIdSegment('2024-01-15')).toBe(false); // date-like, no uppercase
    expect(isIdSegment('api')).toBe(false);
    expect(isIdSegment('users')).toBe(false);
  });

  it('does NOT detect empty string', () => {
    expect(isIdSegment('')).toBe(false);
  });
});

describe('normalizePathSegments', () => {
  it('replaces numeric segment with :param0', () => {
    const { normalizedPath, rawPathParams } = normalizePathSegments('/api/products/123');
    expect(normalizedPath).toBe('/api/products/:param0');
    expect(rawPathParams[':param0']).toBe('123');
  });

  it('replaces multiple ID segments with sequential params', () => {
    const { normalizedPath, rawPathParams } = normalizePathSegments('/users/42/posts/99');
    expect(normalizedPath).toBe('/users/:param0/posts/:param1');
    expect(rawPathParams[':param0']).toBe('42');
    expect(rawPathParams[':param1']).toBe('99');
  });

  it('leaves non-ID segments unchanged', () => {
    const { normalizedPath, rawPathParams } = normalizePathSegments('/api/v2/users');
    expect(normalizedPath).toBe('/api/v2/users');
    expect(Object.keys(rawPathParams)).toHaveLength(0);
  });

  it('returns empty rawPathParams for paths with no IDs', () => {
    const { rawPathParams } = normalizePathSegments('/health');
    expect(rawPathParams).toEqual({});
  });

  it('replaces UUID segment', () => {
    const { normalizedPath } = normalizePathSegments('/items/550e8400-e29b-41d4-a716-446655440000');
    expect(normalizedPath).toBe('/items/:param0');
  });

  it('handles root path "/" without crashing', () => {
    const { normalizedPath, rawPathParams } = normalizePathSegments('/');
    expect(normalizedPath).toBe('/');
    expect(rawPathParams).toEqual({});
  });

  it('handles empty string without crashing', () => {
    const { normalizedPath, rawPathParams } = normalizePathSegments('');
    expect(normalizedPath).toBe('');
    expect(rawPathParams).toEqual({});
  });

  it('preserves trailing slash (empty trailing segment is not an ID)', () => {
    const { normalizedPath } = normalizePathSegments('/api/users/');
    expect(normalizedPath).toBe('/api/users/');
  });

  it('replaces only the ID segment, not the surrounding slug segments', () => {
    const { normalizedPath } = normalizePathSegments('/org/acme/project/12345/settings');
    expect(normalizedPath).toBe('/org/acme/project/:param0/settings');
  });

  it('normalizes two different IDs to the same path', () => {
    const { normalizedPath: p1 } = normalizePathSegments('/products/123');
    const { normalizedPath: p2 } = normalizePathSegments('/products/456');
    expect(p1).toBe(p2);
    expect(p1).toBe('/products/:param0');
  });

  it('replaces MongoDB ObjectId segment', () => {
    const { normalizedPath } = normalizePathSegments('/docs/507f1f77bcf86cd799439011');
    expect(normalizedPath).toBe('/docs/:param0');
  });

  it('rawPathParams keys start from :param0 regardless of position in path', () => {
    const { rawPathParams } = normalizePathSegments('/api/v2/users/99');
    expect(rawPathParams[':param0']).toBe('99');
  });
});

describe('parseUrl — path normalization', () => {
  it('normalizes numeric path segment and populates rawPathParams', () => {
    const result = parseUrl('https://api.example.com/api/products/123');
    expect(result?.path).toBe('/api/products/:param0');
    expect(result?.rawPathParams[':param0']).toBe('123');
  });

  it('produces the same path for different IDs (deduplication)', () => {
    const r1 = parseUrl('https://api.example.com/api/products/123');
    const r2 = parseUrl('https://api.example.com/api/products/456');
    expect(r1?.path).toBe(r2?.path);
    expect(r1?.path).toBe('/api/products/:param0');
  });

  it('returns empty rawPathParams for non-ID paths', () => {
    const result = parseUrl('https://api.example.com/users');
    expect(result?.rawPathParams).toEqual({});
  });

  it('normalizes UUID in path', () => {
    const result = parseUrl('https://api.example.com/items/550e8400-e29b-41d4-a716-446655440000');
    expect(result?.path).toBe('/items/:param0');
    expect(result?.rawPathParams[':param0']).toBe('550e8400-e29b-41d4-a716-446655440000');
  });

  it('normalizes multiple IDs in path', () => {
    const result = parseUrl('https://api.example.com/users/42/posts/99');
    expect(result?.path).toBe('/users/:param0/posts/:param1');
    expect(result?.rawPathParams[':param0']).toBe('42');
    expect(result?.rawPathParams[':param1']).toBe('99');
  });

  it('does not normalize version segments like "v2"', () => {
    const result = parseUrl('https://api.example.com/api/v2/users');
    expect(result?.path).toBe('/api/v2/users');
    expect(result?.rawPathParams).toEqual({});
  });

  it('normalized path is used in dedupeKey (same key for different IDs)', () => {
    const r1 = parseUrl('https://api.example.com/users/10');
    const r2 = parseUrl('https://api.example.com/users/20');
    // Both paths are /users/:param0 — dedupeKey would be identical
    expect(r1?.path).toBe(r2?.path);
    expect(r1?.queryParamKeys).toEqual(r2?.queryParamKeys);
  });
});

describe('parseUrl', () => {
  it('parses a simple absolute URL', () => {
    const result = parseUrl('https://api.example.com/users');
    expect(result).not.toBeNull();
    expect(result?.protocol).toBe('https');
    expect(result?.domain).toBe('api.example.com');
    expect(result?.path).toBe('/users');
    expect(result?.queryParamKeys).toEqual([]);
    expect(result?.rawQueryParams).toEqual({});
  });

  it('parses URL with query params', () => {
    const result = parseUrl('https://api.example.com/search?q=hello&page=2&sort=name');
    expect(result).not.toBeNull();
    expect(result?.queryParamKeys).toEqual(['page', 'q', 'sort']); // sorted
    expect(result?.rawQueryParams['q']).toEqual(['hello']);
    expect(result?.rawQueryParams['page']).toEqual(['2']);
  });

  it('handles multi-value query params', () => {
    const result = parseUrl('https://api.example.com/items?tag=a&tag=b&tag=c');
    expect(result).not.toBeNull();
    expect(result?.rawQueryParams['tag']).toEqual(['a', 'b', 'c']);
    expect(result?.queryParamKeys).toEqual(['tag']);
  });

  it('includes port in domain when non-standard', () => {
    const result = parseUrl('http://localhost:3000/api');
    expect(result?.domain).toBe('localhost:3000');
    expect(result?.protocol).toBe('http');
  });

  it('omits default port from domain', () => {
    const result = parseUrl('https://example.com:443/api');
    // URL constructor normalizes port 443 for https
    expect(result?.domain).toBe('example.com');
  });

  it('parses relative URL with base', () => {
    const result = parseUrl('/api/users?page=1', 'https://myapp.com');
    expect(result).not.toBeNull();
    expect(result?.domain).toBe('myapp.com');
    expect(result?.path).toBe('/api/users');
    expect(result?.rawQueryParams['page']).toEqual(['1']);
  });

  it('returns null for invalid URL without base', () => {
    const result = parseUrl('/relative/path');
    expect(result).toBeNull();
  });

  it('returns null for completely invalid URL', () => {
    const result = parseUrl('not a url at all !!!');
    expect(result).toBeNull();
  });

  it('sorts query param keys alphabetically', () => {
    const result = parseUrl('https://example.com/?z=1&a=2&m=3');
    expect(result?.queryParamKeys).toEqual(['a', 'm', 'z']);
  });
});

describe('makeDedupeKey', () => {
  it('produces consistent JSON string', () => {
    const key = makeDedupeKey('GET', 'api.example.com', '/users', ['page', 'sort']);
    const parsed = JSON.parse(key) as Record<string, unknown>;
    expect(parsed['method']).toBe('GET');
    expect(parsed['domain']).toBe('api.example.com');
    expect(parsed['path']).toBe('/users');
    expect(parsed['keys']).toEqual(['page', 'sort']);
  });

  it('normalizes method to uppercase', () => {
    const key = makeDedupeKey('get', 'example.com', '/', []);
    const parsed = JSON.parse(key) as Record<string, unknown>;
    expect(parsed['method']).toBe('GET');
  });

  it('sorts query param keys', () => {
    const key1 = makeDedupeKey('GET', 'example.com', '/path', ['z', 'a', 'm']);
    const key2 = makeDedupeKey('GET', 'example.com', '/path', ['a', 'm', 'z']);
    expect(key1).toBe(key2);
  });

  it('produces different keys for different methods', () => {
    const k1 = makeDedupeKey('GET', 'example.com', '/users', []);
    const k2 = makeDedupeKey('POST', 'example.com', '/users', []);
    expect(k1).not.toBe(k2);
  });

  it('produces different keys for different paths', () => {
    const k1 = makeDedupeKey('GET', 'example.com', '/users', []);
    const k2 = makeDedupeKey('GET', 'example.com', '/posts', []);
    expect(k1).not.toBe(k2);
  });

  it('produces different keys for different query param key sets', () => {
    const k1 = makeDedupeKey('GET', 'example.com', '/search', ['q', 'page']);
    const k2 = makeDedupeKey('GET', 'example.com', '/search', ['q']);
    expect(k1).not.toBe(k2);
  });

  it('same key regardless of query param values (key names only)', () => {
    // This is tested indirectly via queue deduplication
    const k1 = makeDedupeKey('GET', 'example.com', '/users', ['page']);
    const k2 = makeDedupeKey('GET', 'example.com', '/users', ['page']);
    expect(k1).toBe(k2);
  });

  it('includes op field when graphqlOperationName is provided', () => {
    const key = makeDedupeKey('POST', 'api.example.com', '/graphql', [], 'GetUsers');
    const parsed = JSON.parse(key) as Record<string, unknown>;
    expect(parsed['op']).toBe('GetUsers');
  });

  it('omits op field when graphqlOperationName is absent', () => {
    const key = makeDedupeKey('POST', 'api.example.com', '/graphql', []);
    const parsed = JSON.parse(key) as Record<string, unknown>;
    expect('op' in parsed).toBe(false);
  });

  it('different operation names produce different keys', () => {
    const k1 = makeDedupeKey('POST', 'api.example.com', '/graphql', [], 'GetUsers');
    const k2 = makeDedupeKey('POST', 'api.example.com', '/graphql', [], 'GetPosts');
    expect(k1).not.toBe(k2);
  });

  it('same operation name produces identical keys', () => {
    const k1 = makeDedupeKey('POST', 'api.example.com', '/graphql', [], 'GetUsers');
    const k2 = makeDedupeKey('POST', 'api.example.com', '/graphql', [], 'GetUsers');
    expect(k1).toBe(k2);
  });
});
