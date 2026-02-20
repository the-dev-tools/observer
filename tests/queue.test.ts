import { describe, it, expect } from 'vitest';
import { EventQueue } from '../src/queue.ts';
import type { CapturedRequest } from '../src/types.ts';

function makeCapturedRequest(
  path: string,
  queryParams: Record<string, string> = {},
  method = 'GET',
  graphqlOperationName?: string
): CapturedRequest {
  return {
    method,
    protocol: 'https',
    domain: 'api.example.com',
    path,
    queryParams,
    pathParams: {},
    requestHeaders: {},
    requestBody: null,
    responseStatus: 200,
    responseHeaders: {},
    responseBody: null,
    timestamp: Date.now(),
    duration: 50,
    ...(graphqlOperationName !== undefined ? { graphqlOperationName } : {}),
  };
}

describe('EventQueue', () => {
  it('starts empty', () => {
    const queue = new EventQueue();
    expect(queue.size()).toBe(0);
  });

  it('adds entries', () => {
    const queue = new EventQueue();
    queue.push(makeCapturedRequest('/users'));
    expect(queue.size()).toBe(1);
  });

  it('deduplicates same method+domain+path with same query param keys', () => {
    const queue = new EventQueue();
    queue.push(makeCapturedRequest('/users', { page: 'hash1' }));
    queue.push(makeCapturedRequest('/users', { page: 'hash2' }));
    expect(queue.size()).toBe(1);
  });

  it('increments count on deduplication', () => {
    const queue = new EventQueue();
    queue.push(makeCapturedRequest('/users', { page: 'hash1' }));
    queue.push(makeCapturedRequest('/users', { page: 'hash2' }));
    queue.push(makeCapturedRequest('/users', { page: 'hash3' }));
    const entries = queue.flush();
    expect(entries[0]?.count).toBe(3);
  });

  it('does NOT deduplicate different paths', () => {
    const queue = new EventQueue();
    queue.push(makeCapturedRequest('/users'));
    queue.push(makeCapturedRequest('/posts'));
    expect(queue.size()).toBe(2);
  });

  it('does NOT deduplicate different methods', () => {
    const queue = new EventQueue();
    queue.push(makeCapturedRequest('/users', {}, 'GET'));
    queue.push(makeCapturedRequest('/users', {}, 'POST'));
    expect(queue.size()).toBe(2);
  });

  it('does NOT deduplicate different query param key sets', () => {
    const queue = new EventQueue();
    queue.push(makeCapturedRequest('/users', { page: 'hash1' }));
    queue.push(makeCapturedRequest('/users', { page: 'hash1', sort: 'hash2' }));
    expect(queue.size()).toBe(2);
  });

  it('deduplicates regardless of query param value hashes', () => {
    const queue = new EventQueue();
    // /users?page=1 and /users?page=2 have same key set ["page"]
    queue.push(makeCapturedRequest('/users', { page: 'aaaaaa' }));
    queue.push(makeCapturedRequest('/users', { page: 'bbbbbb' }));
    expect(queue.size()).toBe(1);
  });

  it('flush returns all entries', () => {
    const queue = new EventQueue();
    queue.push(makeCapturedRequest('/users'));
    queue.push(makeCapturedRequest('/posts'));
    const entries = queue.flush();
    expect(entries).toHaveLength(2);
  });

  it('flush clears the queue', () => {
    const queue = new EventQueue();
    queue.push(makeCapturedRequest('/users'));
    queue.flush();
    expect(queue.size()).toBe(0);
  });

  it('entries contain the dedupeKey', () => {
    const queue = new EventQueue();
    queue.push(makeCapturedRequest('/users', { page: 'hash1' }));
    const entries = queue.flush();
    expect(entries[0]?.dedupeKey).toBeTruthy();
    const parsed = JSON.parse(entries[0]?.dedupeKey ?? '{}') as Record<string, unknown>;
    expect(parsed['path']).toBe('/users');
    expect(parsed['keys']).toContain('page');
  });

  it('handles empty flush gracefully', () => {
    const queue = new EventQueue();
    const entries = queue.flush();
    expect(entries).toEqual([]);
  });

  it('each entry starts with count 1', () => {
    const queue = new EventQueue();
    queue.push(makeCapturedRequest('/users'));
    const entries = queue.flush();
    expect(entries[0]?.count).toBe(1);
  });

  it('different GraphQL operations on same endpoint are NOT deduplicated', () => {
    const queue = new EventQueue();
    queue.push(makeCapturedRequest('/graphql', {}, 'POST', 'GetUsers'));
    queue.push(makeCapturedRequest('/graphql', {}, 'POST', 'GetPosts'));
    expect(queue.size()).toBe(2);
  });

  it('same GraphQL operation on same endpoint IS deduplicated', () => {
    const queue = new EventQueue();
    queue.push(makeCapturedRequest('/graphql', {}, 'POST', 'GetUsers'));
    queue.push(makeCapturedRequest('/graphql', {}, 'POST', 'GetUsers'));
    expect(queue.size()).toBe(1);
    const entries = queue.flush();
    expect(entries[0]?.count).toBe(2);
  });
});
