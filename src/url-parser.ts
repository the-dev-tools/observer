export interface ParsedUrl {
  protocol: string;
  domain: string;
  path: string;
  queryParamKeys: string[];
  rawQueryParams: Record<string, string[]>;
  rawPathParams: Record<string, string>;
}

const ID_PATTERNS: RegExp[] = [
  /^\d+$/,
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  /^[0-9a-f]{24}$/,
  /^[0-9a-f]{8,}$/,
  /^[0-9A-HJKMNP-TV-Z]{26}$/,
];

function isBase64urlId(segment: string): boolean {
  if (segment.length < 8) return false;
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) return false;
  return /[A-Z]/.test(segment) && /[0-9]/.test(segment);
}

export function isIdSegment(segment: string): boolean {
  for (const pattern of ID_PATTERNS) {
    if (pattern.test(segment)) return true;
  }
  return isBase64urlId(segment);
}

export function normalizePathSegments(pathname: string): {
  normalizedPath: string;
  rawPathParams: Record<string, string>;
} {
  const rawPathParams: Record<string, string> = {};
  let paramIndex = 0;

  const normalized = pathname
    .split('/')
    .map((segment) => {
      if (segment !== '' && isIdSegment(segment)) {
        const key = `:param${paramIndex++}`;
        rawPathParams[key] = segment;
        return key;
      }
      return segment;
    })
    .join('/');

  return { normalizedPath: normalized, rawPathParams };
}

export function parseUrl(rawUrl: string, baseUrl?: string): ParsedUrl | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl, baseUrl);
  } catch {
    return null;
  }

  const domain = parsed.port
    ? `${parsed.hostname}:${parsed.port}`
    : parsed.hostname;

  const rawQueryParams: Record<string, string[]> = {};
  const queryParamKeys: string[] = [];

  parsed.searchParams.forEach((value, key) => {
    const existing = rawQueryParams[key];
    if (existing === undefined) {
      rawQueryParams[key] = [value];
      queryParamKeys.push(key);
    } else {
      existing.push(value);
    }
  });

  queryParamKeys.sort();

  const { normalizedPath, rawPathParams } = normalizePathSegments(parsed.pathname);

  return {
    protocol: parsed.protocol.replace(':', ''),
    domain,
    path: normalizedPath,
    queryParamKeys,
    rawQueryParams,
    rawPathParams,
  };
}

export function makeDedupeKey(
  method: string,
  domain: string,
  path: string,
  queryParamKeys: string[],
  graphqlOperationName?: string
): string {
  return JSON.stringify({
    method: method.toUpperCase(),
    domain,
    path,
    keys: [...queryParamKeys].sort(),
    ...(graphqlOperationName !== undefined ? { op: graphqlOperationName } : {}),
  });
}
