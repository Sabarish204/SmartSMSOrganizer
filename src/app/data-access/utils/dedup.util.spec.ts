import {
  computeDedupHash,
  escapeLikePattern,
  normalizeAddress,
  sanitizeFtsQuery,
} from './dedup.util';

describe('dedup.util', () => {
  it('normalizes phone numbers and alphanumeric DLT headers consistently', () => {
    expect(normalizeAddress('+91 98000-00101')).toBe('9800000101');
    expect(normalizeAddress('9800000101')).toBe('9800000101');
    expect(normalizeAddress(' vm-hdfcbk ')).toBe('VM-HDFCBK');
  });

  it('produces identical dedup hashes across millisecond drift and whitespace', async () => {
    const h1 = await computeDedupHash('+91 98000 00101', 'incoming', 1_766_860_800_120, 'Hello  world');
    const h2 = await computeDedupHash('9800000101', 'incoming', 1_766_860_800_980, '  Hello world ');
    expect(h1).toBe(h2);

    const h3 = await computeDedupHash('9800000101', 'outgoing', 1_766_860_800_120, 'Hello world');
    expect(h3).not.toBe(h1);
  });

  it('escapes SQL LIKE wildcards and sanitizes untrusted FTS5 queries', () => {
    expect(escapeLikePattern('100%_done\\')).toBe('100\\%\\_done\\\\');
    expect(sanitizeFtsQuery('HDFC "DROP" OR 1=1')).toBe('"HDFC"* AND "DROP"* AND "OR"* AND "11"*');
    expect(sanitizeFtsQuery('***')).toBe('');
  });
});
