import { BackupCryptoError, BackupCryptoService } from './backup-crypto.service';

describe('BackupCryptoService', () => {
  const service = new BackupCryptoService();
  // Use reduced iterations solely inside unit tests for fast execution; prod defaults to 210,000.
  const TEST_ITERS = 10_000;

  it('encrypts and decrypts payloads with Unicode, emojis, and multiline SMS intact', async () => {
    const sample = JSON.stringify({
      msg: 'Sent ₹1,450.00 to Blue Tokai ☕\nRef 636129840112\nनमस्ते',
    });
    const env = await service.encryptPayload(sample, 'Strong!Pass#2026', TEST_ITERS);

    expect(String.fromCharCode(...env.bytes.slice(0, 4))).toBe('SSMS');
    expect(env.bytes[4]).toBe(1);
    expect(env.keyId.length).toBe(16);
    expect(env.sha256Ciphertext.length).toBe(64);
    expect(env.bytes.includes(0x20)).toBeDefined();
    // Ensure passphrase never appears in archive bytes
    expect(new TextDecoder('latin1').decode(env.bytes)).not.toContain('Strong!Pass#2026');

    const decrypted = await service.decryptPayload(env.bytes, 'Strong!Pass#2026');
    expect(decrypted).toBe(sample);

    const hint = service.peekKeyHint(env.bytes);
    expect(hint.version).toBe(1);
    expect(hint.iterations).toBe(TEST_ITERS);
    expect(hint.saltHex.length).toBe(64);
  });

  it('rejects wrong passphrase and single-bit ciphertext tampering', async () => {
    const env = await service.encryptPayload('{"ok":true}', 'CorrectHorse99', TEST_ITERS);

    await expect(service.decryptPayload(env.bytes, 'WrongPassphrase99')).rejects.toMatchObject({
      code: 'DECRYPTION_FAILED',
    });

    const tampered = env.bytes.slice();
    tampered[tampered.length - 5] ^= 0x01;
    await expect(service.decryptPayload(tampered, 'CorrectHorse99')).rejects.toBeInstanceOf(
      BackupCryptoError
    );
  });

  it('rejects short passphrases and corrupt magic headers', async () => {
    await expect(service.encryptPayload('{}', 'short', TEST_ITERS)).rejects.toMatchObject({
      code: 'INVALID_PASSPHRASE',
    });

    const junk = new Uint8Array(100);
    await expect(service.decryptPayload(junk, 'ValidPass#1')).rejects.toMatchObject({
      code: 'CORRUPT_HEADER',
    });
  });

  it('encrypts and decrypts large >2MB payloads without stream backpressure deadlock', async () => {
    // Build a ~2.2MB JSON payload matching a real multi-thousand SMS archive.
    const chunk = 'Transaction alert Rs.1,234.56 debited via UPI Ref 987654321012 at Coffee Shop. ';
    const largePayload = JSON.stringify({
      messages: Array.from({ length: 28_000 }, (_, i) => `${i}:${chunk}`),
    });
    expect(largePayload.length).toBeGreaterThan(2_000_000);

    const env = await service.encryptPayload(largePayload, 'LargeBackup!2026', TEST_ITERS);
    expect(env.plainSizeBytes).toBeGreaterThan(2_000_000);
    expect(env.encryptedSizeBytes).toBeLessThan(env.plainSizeBytes);

    const decrypted = await service.decryptPayload(env.bytes, 'LargeBackup!2026');
    expect(decrypted).toBe(largePayload);
  });
});
