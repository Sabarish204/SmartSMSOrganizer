import { SmsDirectionDb } from '../models/db-entities';

/**
 * Normalizes phone numbers (retaining trailing 10 digits for Indian/international
 * consistency when numeric) or uppercases alphanumeric DLT sender headers.
 */
export function normalizeAddress(address: string): string {
  const trimmed = address.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length >= 10 && /^[+\d\s\-()]+$/.test(trimmed)) {
    return digits.slice(-10);
  }
  return trimmed.toUpperCase().replace(/\s+/g, '');
}

/**
 * Deterministic SHA-256 hex digest using Web Crypto API (available in modern
 * Android WebView & Node 22).
 */
export async function sha256Hex(input: string): Promise<string> {
  if (typeof globalThis.crypto?.subtle?.digest === 'function') {
    const encoded = new TextEncoder().encode(input);
    const buffer = await globalThis.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return fnv1aFallbackHex(input);
}

/**
 * Synchronous FNV-1a dual-64-bit hash fallback used only when Web Crypto is
 * unavailable or for fast deterministic migration checksums.
 */
export function fnv1aFallbackHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

/**
 * Produces the canonical deduplication key specified in docs/DATABASE.md:
 * SHA-256(normalized_address | direction | timestamp_sec | normalized_body)
 */
export async function computeDedupHash(
  address: string,
  direction: SmsDirectionDb,
  timestampMs: number,
  body: string
): Promise<string> {
  const canonical = `${normalizeAddress(address)}|${direction}|${Math.floor(timestampMs / 1000)}|${body.trim().replace(/\s+/g, ' ')}`;
  return sha256Hex(canonical);
}

/**
 * Synchronous dedup key helper for high-throughput batch seeding/tests.
 */
export function computeDedupHashSync(
  address: string,
  direction: SmsDirectionDb,
  timestampMs: number,
  body: string
): string {
  const canonical = `${normalizeAddress(address)}|${direction}|${Math.floor(timestampMs / 1000)}|${body.trim().replace(/\s+/g, ' ')}`;
  return fnv1aFallbackHex(canonical) + '-' + canonical.length.toString(16);
}

export function escapeLikePattern(query: string): string {
  return query.replace(/[\\%_]/g, '\\$&');
}

/**
 * Converts arbitrary user search text into a safe FTS5 prefix query, stripping
 * FTS operator syntax so untrusted input can never throw a syntax error.
 */
export function sanitizeFtsQuery(rawQuery: string): string {
  const tokens = rawQuery
    .trim()
    .split(/\s+/)
    .map((tok) => tok.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter((tok) => tok.length > 0);
  if (tokens.length === 0) return '';
  return tokens.map((tok) => `"${tok}"*`).join(' AND ');
}
