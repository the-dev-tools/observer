import { describe, it, expect, beforeEach } from 'vitest';
import {
  sha256,
  hashToken,
  hashSpaceSplit,
  hashRecord,
  hashQueryParams,
  hashJsonTree,
  hashBody,
  clearHashCache,
} from '../src/hasher.ts';

describe('sha256', () => {
  it('produces a 64-character hex string', async () => {
    const h = await sha256('hello');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is deterministic for the same input', async () => {
    const h1 = await sha256('hello');
    const h2 = await sha256('hello');
    expect(h1).toBe(h2);
  });

  it('produces different hashes for different inputs', async () => {
    const h1 = await sha256('hello');
    const h2 = await sha256('world');
    expect(h1).not.toBe(h2);
  });

  it('matches known SHA-256 value', async () => {
    // SHA-256 of empty string
    const h = await sha256('');
    expect(h).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    );
  });
});

describe('hashToken', () => {
  beforeEach(() => clearHashCache());

  it('caches results to avoid recomputing', async () => {
    const h1 = await hashToken('Bearer');
    const h2 = await hashToken('Bearer');
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
  });

  it('returns unique hash per token', async () => {
    const h1 = await hashToken('token1');
    const h2 = await hashToken('token2');
    expect(h1).not.toBe(h2);
  });
});

describe('hashSpaceSplit', () => {
  beforeEach(() => clearHashCache());

  it('splits "Bearer token" into two hashed parts', async () => {
    const result = await hashSpaceSplit('Bearer eyJhbGci...');
    const parts = result.split(' ');
    expect(parts).toHaveLength(2);
    expect(parts[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(parts[1]).toMatch(/^[0-9a-f]{64}$/);
  });

  it('preserves structural information (2-part vs 1-part)', async () => {
    const twoPartResult = await hashSpaceSplit('Bearer mytoken');
    const onePartResult = await hashSpaceSplit('apikey123');
    expect(twoPartResult.split(' ')).toHaveLength(2);
    expect(onePartResult.split(' ')).toHaveLength(1);
  });

  it('hashes each token independently', async () => {
    const bearerHash = await hashToken('Bearer');
    const tokenHash = await hashToken('mytoken');
    const result = await hashSpaceSplit('Bearer mytoken');
    expect(result).toBe(`${bearerHash} ${tokenHash}`);
  });

  it('handles single token with no spaces', async () => {
    const result = await hashSpaceSplit('simplevalue');
    expect(result.split(' ')).toHaveLength(1);
    expect(result).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('hashRecord', () => {
  beforeEach(() => clearHashCache());

  it('hashes all values using space-split', async () => {
    const result = await hashRecord({
      authorization: 'Bearer mytoken',
      'content-type': 'application/json',
    });
    expect(result['authorization']?.split(' ')).toHaveLength(2);
    expect(result['content-type']?.split(' ')).toHaveLength(1);
  });

  it('preserves keys unchanged', async () => {
    const result = await hashRecord({ 'x-api-key': 'secret123' });
    expect(Object.keys(result)).toContain('x-api-key');
  });

  it('handles empty record', async () => {
    const result = await hashRecord({});
    expect(result).toEqual({});
  });
});

describe('hashQueryParams', () => {
  beforeEach(() => clearHashCache());

  it('hashes each param as a single token (no space-split)', async () => {
    const result = await hashQueryParams({ page: ['1'], sort: ['name'] });
    expect(result['page']).toMatch(/^[0-9a-f]{64}$/);
    expect(result['sort']).toMatch(/^[0-9a-f]{64}$/);
  });

  it('joins multi-value params and hashes as one token', async () => {
    const result = await hashQueryParams({ ids: ['1', '2', '3'] });
    expect(result['ids']).toMatch(/^[0-9a-f]{64}$/);
  });

  it('handles empty params', async () => {
    const result = await hashQueryParams({});
    expect(result).toEqual({});
  });
});

describe('hashJsonTree', () => {
  beforeEach(() => clearHashCache());

  it('hashes string leaves', async () => {
    const result = await hashJsonTree('hello');
    expect(result).toMatch(/^[0-9a-f]{64}$/);
  });

  it('hashes number leaves', async () => {
    const result = await hashJsonTree(42);
    expect(result).toMatch(/^[0-9a-f]{64}$/);
  });

  it('preserves null as-is', async () => {
    const result = await hashJsonTree(null);
    expect(result).toBeNull();
  });

  it('preserves booleans as-is', async () => {
    expect(await hashJsonTree(true)).toBe(true);
    expect(await hashJsonTree(false)).toBe(false);
  });

  it('preserves object structure but hashes leaf values', async () => {
    const result = (await hashJsonTree({
      name: 'Alice',
      age: 30,
      active: true,
    })) as Record<string, unknown>;
    expect(result['name']).toMatch(/^[0-9a-f]{64}$/);
    expect(result['age']).toMatch(/^[0-9a-f]{64}$/);
    expect(result['active']).toBe(true);
  });

  it('preserves array structure', async () => {
    const result = (await hashJsonTree(['a', 'b', 'c'])) as unknown[];
    expect(result).toHaveLength(3);
    for (const item of result) {
      expect(item).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('preserves keys in nested objects', async () => {
    const result = (await hashJsonTree({
      user: { id: 1, name: 'Bob' },
    })) as Record<string, unknown>;
    const user = result['user'] as Record<string, unknown>;
    expect(Object.keys(user)).toContain('id');
    expect(Object.keys(user)).toContain('name');
    expect(user['id']).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('hashBody', () => {
  beforeEach(() => clearHashCache());

  it('returns null for null body with no content type', async () => {
    const result = await hashBody(null, '');
    expect(result).toBeNull();
  });

  it('returns binary for null body with multipart content type', async () => {
    const result = await hashBody(null, 'multipart/form-data');
    expect(result).toEqual({ type: 'binary', data: null });
  });

  it('returns binary for null body with octet-stream content type', async () => {
    const result = await hashBody(null, 'application/octet-stream');
    expect(result).toEqual({ type: 'binary', data: null });
  });

  it('parses and hashes JSON body', async () => {
    const result = await hashBody(
      JSON.stringify({ name: 'Alice', age: 30 }),
      'application/json'
    );
    expect(result?.type).toBe('json');
    if (result?.type === 'json') {
      const data = result.data as Record<string, unknown>;
      expect(data['name']).toMatch(/^[0-9a-f]{64}$/);
      expect(data['age']).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('parses form-urlencoded body', async () => {
    const result = await hashBody(
      'username=alice&password=secret',
      'application/x-www-form-urlencoded'
    );
    expect(result?.type).toBe('form');
    if (result?.type === 'form') {
      expect(result.data['username']).toMatch(/^[0-9a-f]{64}$/);
      expect(result.data['password']).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('space-split hashes plain text body', async () => {
    const result = await hashBody('hello world', 'text/plain');
    expect(result?.type).toBe('text');
    if (result?.type === 'text') {
      expect(result.data.split(' ')).toHaveLength(2);
    }
  });

  it('handles JSON content type with charset suffix', async () => {
    const result = await hashBody(
      JSON.stringify({ x: 1 }),
      'application/json; charset=utf-8'
    );
    expect(result?.type).toBe('json');
  });
});

describe('hashBody – GraphQL', () => {
  beforeEach(() => clearHashCache());

  it('application/graphql returns type graphql with undefined operationName', async () => {
    const result = await hashBody('{ users { id } }', 'application/graphql');
    expect(result?.type).toBe('graphql');
    if (result?.type === 'graphql') {
      expect(result.operationName).toBeUndefined();
      expect(typeof result.data).toBe('string');
      expect(result.data as string).toMatch(/^[0-9a-f]{64}(\s[0-9a-f]{64})*$/);
    }
  });

  it('application/json with query field returns type graphql', async () => {
    const result = await hashBody(
      JSON.stringify({ query: '{ users { id } }' }),
      'application/json'
    );
    expect(result?.type).toBe('graphql');
  });

  it('operationName is preserved unhashed', async () => {
    const result = await hashBody(
      JSON.stringify({ query: '{ users { id } }', operationName: 'GetUsers' }),
      'application/json'
    );
    expect(result?.type).toBe('graphql');
    if (result?.type === 'graphql') {
      expect(result.operationName).toBe('GetUsers');
    }
  });

  it('operationName is undefined when absent', async () => {
    const result = await hashBody(
      JSON.stringify({ query: '{ users { id } }' }),
      'application/json'
    );
    expect(result?.type).toBe('graphql');
    if (result?.type === 'graphql') {
      expect(result.operationName).toBeUndefined();
    }
  });

  it('application/json without query field returns type json', async () => {
    const result = await hashBody(
      JSON.stringify({ name: 'Alice' }),
      'application/json'
    );
    expect(result?.type).toBe('json');
  });

  it('variables values are hashed', async () => {
    const result = await hashBody(
      JSON.stringify({ query: '{ users { id } }', variables: { userId: 'abc123' } }),
      'application/json'
    );
    expect(result?.type).toBe('graphql');
    if (result?.type === 'graphql') {
      const data = result.data as Record<string, unknown>;
      const variables = data['variables'] as Record<string, unknown>;
      expect(variables['userId']).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});

describe('clearHashCache', () => {
  it('clears the cache so identical inputs produce fresh hashes (still equal)', async () => {
    const h1 = await hashToken('test');
    clearHashCache();
    const h2 = await hashToken('test');
    // Same hash value since SHA-256 is deterministic
    expect(h1).toBe(h2);
  });
});
