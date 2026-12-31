import { Injectable } from '@angular/core';

const MAGIC_BYTES = new Uint8Array([0x53, 0x53, 0x4d, 0x53]); // "SSMS"
const ENVELOPE_VERSION = 0x01;
const KDF_PBKDF2_SHA256 = 0x01;
export const DEFAULT_PBKDF2_ITERATIONS = 210_000;
const SALT_BYTES = 32;
const IV_BYTES = 12;
const HEADER_BYTES = 4 + 1 + 1 + 4 + SALT_BYTES + IV_BYTES; // 54 bytes

export interface EncryptedBackupEnvelope {
  bytes: Uint8Array;
  keyId: string;
  sha256Ciphertext: string;
  plainSizeBytes: number;
  encryptedSizeBytes: number;
  iterations: number;
}

export class BackupCryptoError extends Error {
  constructor(
    public readonly code: 'INVALID_PASSPHRASE' | 'CORRUPT_HEADER' | 'DECRYPTION_FAILED' | 'UNSUPPORTED_VERSION',
    message: string
  ) {
    super(message);
    this.name = 'BackupCryptoError';
  }
}

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

/**
 * Client-side backup encryption engine implementing:
 * gzip compression -> PBKDF2-HMAC-SHA256 (210k iterations, CSPRNG 32B salt)
 *                  -> AES-256-GCM (CSPRNG 12B IV, 128-bit auth tag).
 *
 * Envelope binary layout:
 * [0..3]  "SSMS" magic header
 * [4]     Envelope version (0x01)
 * [5]     KDF ID (0x01 = PBKDF2-HMAC-SHA256)
 * [6..9]  PBKDF2 iterations (uint32 BE)
 * [10..41] 32-byte random salt
 * [42..53] 12-byte random GCM IV
 * [54..]  AES-256-GCM ciphertext + 16-byte tag
 *
 * NEVER stores encryption keys or passphrases in the output file.
 */
@Injectable({ providedIn: 'root' })
export class BackupCryptoService {
  async encryptPayload(
    plaintextJson: string,
    passphrase: string,
    iterations = DEFAULT_PBKDF2_ITERATIONS
  ): Promise<EncryptedBackupEnvelope> {
    if (!passphrase || passphrase.length < 8) {
      throw new BackupCryptoError(
        'INVALID_PASSPHRASE',
        'Backup passphrase must be at least 8 characters long.'
      );
    }

    const rawBytes = new TextEncoder().encode(plaintextJson);
    const compressed = await gzipCompress(rawBytes);

    const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const { key, keyId } = await this.deriveKey(passphrase, salt, iterations);

    const cipherBuffer = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv), tagLength: 128 },
      key,
      toArrayBuffer(compressed)
    );
    const ciphertext = new Uint8Array(cipherBuffer);

    const envelope = new Uint8Array(HEADER_BYTES + ciphertext.byteLength);
    envelope.set(MAGIC_BYTES, 0);
    envelope[4] = ENVELOPE_VERSION;
    envelope[5] = KDF_PBKDF2_SHA256;
    new DataView(envelope.buffer).setUint32(6, iterations, false);
    envelope.set(salt, 10);
    envelope.set(iv, 10 + SALT_BYTES);
    envelope.set(ciphertext, HEADER_BYTES);

    const sha256Ciphertext = await sha256BytesHex(envelope);
    return {
      bytes: envelope,
      keyId,
      sha256Ciphertext,
      plainSizeBytes: rawBytes.byteLength,
      encryptedSizeBytes: envelope.byteLength,
      iterations,
    };
  }

  async decryptPayload(envelope: Uint8Array, passphrase: string): Promise<string> {
    if (envelope.byteLength <= HEADER_BYTES + 16) {
      throw new BackupCryptoError('CORRUPT_HEADER', 'Encrypted backup archive is truncated.');
    }

    for (let i = 0; i < MAGIC_BYTES.length; i++) {
      if (envelope[i] !== MAGIC_BYTES[i]) {
        throw new BackupCryptoError('CORRUPT_HEADER', 'Invalid SmartSMS backup magic header.');
      }
    }

    const version = envelope[4];
    if (version !== ENVELOPE_VERSION) {
      throw new BackupCryptoError('UNSUPPORTED_VERSION', `Unsupported envelope version: ${version}`);
    }
    if (envelope[5] !== KDF_PBKDF2_SHA256) {
      throw new BackupCryptoError('CORRUPT_HEADER', 'Unsupported KDF identifier.');
    }

    const iterations = new DataView(envelope.buffer, envelope.byteOffset, envelope.byteLength).getUint32(6, false);
    if (iterations < 10_000 || iterations > 2_000_000) {
      throw new BackupCryptoError('CORRUPT_HEADER', 'Invalid KDF iteration count.');
    }

    const salt = envelope.slice(10, 10 + SALT_BYTES);
    const iv = envelope.slice(10 + SALT_BYTES, HEADER_BYTES);
    const ciphertext = envelope.slice(HEADER_BYTES);

    const { key } = await this.deriveKey(passphrase, salt, iterations);

    let compressedBuffer: ArrayBuffer;
    try {
      compressedBuffer = await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: toArrayBuffer(iv), tagLength: 128 },
        key,
        toArrayBuffer(ciphertext)
      );
    } catch {
      throw new BackupCryptoError(
        'DECRYPTION_FAILED',
        'Decryption failed. The passphrase is incorrect or the backup file was modified.'
      );
    }

    const plainBytes = await gzipDecompress(new Uint8Array(compressedBuffer));
    return new TextDecoder().decode(plainBytes);
  }

  peekKeyHint(envelope: Uint8Array): { version: number; iterations: number; saltHex: string } {
    if (envelope.byteLength < HEADER_BYTES) {
      throw new BackupCryptoError('CORRUPT_HEADER', 'Archive header too short.');
    }
    const view = new DataView(envelope.buffer, envelope.byteOffset, envelope.byteLength);
    const salt = envelope.slice(10, 10 + SALT_BYTES);
    return {
      version: envelope[4],
      iterations: view.getUint32(6, false),
      saltHex: Array.from(salt, (b) => b.toString(16).padStart(2, '0')).join(''),
    };
  }

  private async deriveKey(
    passphrase: string,
    salt: Uint8Array,
    iterations: number
  ): Promise<{ key: CryptoKey; keyId: string }> {
    const baseKey = await globalThis.crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(passphrase),
      'PBKDF2',
      false,
      ['deriveKey', 'deriveBits']
    );

    const key = await globalThis.crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: toArrayBuffer(salt), iterations, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );

    // Non-reversible fingerprint of derived verifier material (never exposes the key)
    const verifierBits = await globalThis.crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: toArrayBuffer(salt), iterations: 1, hash: 'SHA-256' },
      baseKey,
      128
    );
    const keyId = (await sha256BytesHex(new Uint8Array(verifierBits))).slice(0, 16);
    return { key, keyId };
  }
}

export async function sha256BytesHex(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', toArrayBuffer(bytes));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function runTransform(
  input: Uint8Array,
  transform: CompressionStream | DecompressionStream
): Promise<Uint8Array> {
  // Start reading BEFORE writing so the TransformStream never hits backpressure deadlock.
  const readPromise = new Response(transform.readable).arrayBuffer();
  const writer = transform.writable.getWriter();
  const writePromise = (async () => {
    const chunkBytes = 64 * 1024;
    for (let offset = 0; offset < input.byteLength; offset += chunkBytes) {
      const slice = input.subarray(offset, Math.min(offset + chunkBytes, input.byteLength));
      await writer.write(new Uint8Array(toArrayBuffer(slice)));
    }
    await writer.close();
  })();
  const [output] = await Promise.all([readPromise, writePromise]);
  return new Uint8Array(output);
}

async function gzipCompress(input: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') {
    return input;
  }
  return runTransform(input, new CompressionStream('gzip'));
}

async function gzipDecompress(input: Uint8Array): Promise<Uint8Array> {
  // Check gzip magic header 0x1f 0x8b before decompressing
  const isGzip = input.byteLength >= 2 && input[0] === 0x1f && input[1] === 0x8b;
  if (!isGzip || typeof DecompressionStream === 'undefined') {
    return input;
  }
  return runTransform(input, new DecompressionStream('gzip'));
}
