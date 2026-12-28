import { vi } from 'vitest';
import {
  DriveApiError,
  DriveBackupAppProperties,
  GoogleDriveClientService,
} from './google-drive-client.service';

describe('GoogleDriveClientService', () => {
  const client = new GoogleDriveClientService();
  const sampleProps: DriveBackupAppProperties = {
    schemaVersion: '1',
    appVersion: '1.0',
    backupType: 'manual',
    createdAtMs: '1766900000000',
    messageCount: '12',
    plainSizeBytes: '2048',
    keyId: '0123456789abcdef',
    sha256Ciphertext: 'abc',
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lists backups strictly within appDataFolder with bearer auth', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          files: [{ id: 'file-1', name: 'smartsms_backup_v1.enc', size: '512', createdTime: '2026-12-27T00:00:00Z', appProperties: sampleProps }],
        }),
        { status: 200 }
      )
    );

    const files = await client.listBackups('token-xyz');
    expect(files.length).toBe(1);
    expect(files[0].id).toBe('file-1');

    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toContain('spaces=appDataFolder');
    expect((init?.headers as Record<string, string>)['Authorization']).toBe('Bearer token-xyz');
  });

  it('uses multipart upload for small backups and resumable upload above 1 MB', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ id: 'mp-1', name: 'small.enc' }), { status: 200 })
    );

    const small = await client.uploadEncryptedBackup('tok', 'small.enc', new Uint8Array(64), sampleProps);
    expect(small.id).toBe('mp-1');
    expect(String(fetchSpy.mock.calls[0][0])).toContain('uploadType=multipart');

    fetchSpy
      .mockResolvedValueOnce(new Response('', { status: 200, headers: { Location: 'https://upload.example/session/1' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'res-1', name: 'large.enc' }), { status: 200 }));

    const large = await client.uploadEncryptedBackup('tok', 'large.enc', new Uint8Array(1_100_000), sampleProps);
    expect(large.id).toBe('res-1');
    expect(String(fetchSpy.mock.calls[1][0])).toContain('uploadType=resumable');
    expect(String(fetchSpy.mock.calls[2][0])).toBe('https://upload.example/session/1');
  });

  it('maps HTTP 401 and 429 responses to typed DriveApiError codes', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('', { status: 401 }));
    await expect(client.listBackups('expired')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    } satisfies Partial<DriveApiError>);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('', { status: 429 }));
    await expect(client.listBackups('throttled')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    } satisfies Partial<DriveApiError>);
  });
});
