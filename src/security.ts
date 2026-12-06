export const ALLOWED_STORES = new Set([
  'amazon',
  'nykaa',
  'myntra',
  'tira',
  'purplle',
  'zara',
]);

export const ALLOWED_MERCHANT_HOSTS = new Set([
  'www.amazon.in',
  'www.nykaa.com',
  'www.myntra.com',
  'www.tirabeauty.com',
  'www.purplle.com',
  'www.zara.com',
  'linksredirect.com',
]);

export const MAX_AFFILIATE_QUERY_LENGTH = 180;

const SUSPICIOUS_PAYLOAD_PATTERNS: RegExp[] = [
  /[\x00-\x1f\x7f]/,
  /\b0x[0-9a-f]{4,}\b/i,
  /\bUNHEX\s*\(/i,
  /\bCHAR\s*\(\s*\d+(?:\s*,\s*\d+){2,}\s*\)/i,
  /\bUNION(?:\s+ALL)?\s+SELECT\b/i,
  /\b(?:ORDER|GROUP)\s+BY\s+\d+\b/i,
  /\bSELECT\b[\s\S]*\bFROM\b/i,
  /\bSELECT\s+(?:CASE|NULL|@@|CHAR\(|CONCAT\(|0x)/i,
  /\b(?:AND|OR)\s+\d+\s*=\s*\d+\b/i,
  /['"]\s*(?:AND|OR)\s+[\w('"]/i,
  /['"]\s*--|--\s*$|--\+|\/\*[\s\S]*?\*\//,
  /;\s*(?:DROP|DELETE|INSERT|UPDATE|ALTER|EXEC|SELECT|UNION)\b/i,
  /\b(?:SLEEP|BENCHMARK|PG_SLEEP|EXTRACTVALUE|UPDATEXML|LOAD_FILE|DBMS_PIPE)\s*\(/i,
  /\bWAITFOR\s+DELAY\b/i,
  /\b(?:SQLITE_MASTER|SQLITE_TEMP_MASTER|INFORMATION_SCHEMA)\b/i,
  /\b(?:CAST|CONVERT)\s*\([^)]+\bAS\b/i,
  /<\s*(?:script|iframe|svg|img|object|embed)\b|javascript\s*:|\bon(?:error|load|click|mouseover|focus)\s*=/i,
];

export function isValidRetailerStore(store: string): boolean {
  return ALLOWED_STORES.has(store.trim().toLowerCase());
}

export function isSuspiciousPayload(input: unknown): boolean {
  const s = String(input ?? '').trim();
  if (!s) return false;
  return SUSPICIOUS_PAYLOAD_PATTERNS.some((pattern) => pattern.test(s));
}

export function isSafeRedirectUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && ALLOWED_MERCHANT_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export type AffiliateValidationResult =
  | {
      ok: true;
      store: string;
      rawQuery: string;
      asin: string;
    }
  | {
      ok: false;
      status: 400;
      reason: string;
      message: string;
    };

export function validateAffiliateRequest(query: Record<string, unknown>): AffiliateValidationResult {
  if (
    (query.store !== undefined && typeof query.store !== 'string') ||
    (query.q !== undefined && typeof query.q !== 'string') ||
    (query.asin !== undefined && typeof query.asin !== 'string')
  ) {
    return {
      ok: false,
      status: 400,
      reason: 'non_scalar_param',
      message: 'Invalid query parameter type.',
    };
  }

  const store = query.store === undefined ? 'amazon' : query.store.trim().toLowerCase();
  if (!isValidRetailerStore(store)) {
    return {
      ok: false,
      status: 400,
      reason: 'invalid_store',
      message: 'Unsupported retailer store.',
    };
  }

  const rawQuery = typeof query.q === 'string' ? query.q.trim() : '';
  const asin = typeof query.asin === 'string' ? query.asin.trim().toUpperCase() : '';

  if (asin !== '' && !/^[A-Z0-9]{10}$/.test(asin)) {
    return {
      ok: false,
      status: 400,
      reason: 'invalid_asin',
      message: 'Invalid Amazon ASIN format.',
    };
  }

  if (rawQuery.length > MAX_AFFILIATE_QUERY_LENGTH) {
    return {
      ok: false,
      status: 400,
      reason: 'oversized_query',
      message: `Search query exceeds maximum length of ${MAX_AFFILIATE_QUERY_LENGTH} characters.`,
    };
  }

  if (!rawQuery && !asin) {
    return {
      ok: false,
      status: 400,
      reason: 'empty_query',
      message: 'Product query or ASIN is required.',
    };
  }

  if (rawQuery && isSuspiciousPayload(rawQuery)) {
    return {
      ok: false,
      status: 400,
      reason: 'suspicious_payload',
      message: 'Invalid search query.',
    };
  }

  return {
    ok: true,
    store,
    rawQuery,
    asin,
  };
}
