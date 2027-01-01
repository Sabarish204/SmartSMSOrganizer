import { Injectable } from '@angular/core';

export const DRIVE_APP_DATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const RESUMABLE_THRESHOLD_BYTES = 1_048_576; // 1 MB

export interface DriveBackupAppProperties {
  schemaVersion: string;
  appVersion: string;
  backupType: 'manual' | 'daily' | 'weekly' | 'monthly';
  createdAtMs: string;
  messageCount: string;
  plainSizeBytes: string;
  keyId: string;
  sha256Ciphertext: string;
}

export interface DriveBackupFile {
  id: string;
  name: string;
  size: number;
  createdTime: string;
  appProperties: Partial<DriveBackupAppProperties>;
}

export class DriveApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: 'UNAUTHORIZED' | 'RATE_LIMITED' | 'NETWORK' | 'API_ERROR',
    message: string
  ) {
    super(message);
    this.name = 'DriveApiError';
  }
}

/**
 * Real Google Drive REST API v3 client restricted strictly to `appDataFolder`.
 * Never stores, logs, or hardcodes OAuth tokens or client secrets.
 */
@Injectable({ providedIn: 'root' })
export class GoogleDriveClientService {
  async listBackups(accessToken: string): Promise<DriveBackupFile[]> {
    const params = new URLSearchParams({
      spaces: 'appDataFolder',
      orderBy: 'createdTime desc',
      pageSize: '50',
      fields: 'files(id,name,size,createdTime,appProperties)',
      q: "trashed = false and name contains 'smartsms_backup_'",
    });

    const response = await fetch(`${DRIVE_FILES_URL}?${params.toString()}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    await this.assertOk(response, 'list backups');

    const json = (await response.json()) as {
      files?: {
        id: string;
        name: string;
        size?: string;
        createdTime?: string;
        appProperties?: Partial<DriveBackupAppProperties>;
      }[];
    };

    return (json.files ?? []).map((f) => ({
      id: f.id,
      name: f.name,
      size: Number(f.size ?? 0),
      createdTime: f.createdTime ?? '',
      appProperties: f.appProperties ?? {},
    }));
  }

  async uploadEncryptedBackup(
    accessToken: string,
    fileName: string,
    ciphertext: Uint8Array,
    appProperties: DriveBackupAppProperties
  ): Promise<{ id: string; name: string }> {
    const metadata = {
      name: fileName,
      parents: ['appDataFolder'],
      mimeType: 'application/octet-stream',
      appProperties,
    };

    if (ciphertext.byteLength > RESUMABLE_THRESHOLD_BYTES) {
      return this.uploadResumable(accessToken, metadata, ciphertext);
    }
    return this.uploadMultipart(accessToken, metadata, ciphertext);
  }

  async downloadBackup(accessToken: string, fileId: string): Promise<Uint8Array> {
    const url = `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?alt=media`;
    const response = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    await this.assertOk(response, 'download backup');
    return new Uint8Array(await response.arrayBuffer());
  }

  async deleteBackup(accessToken: string, fileId: string): Promise<void> {
    const url = `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}`;
    const response = await fetch(url, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (response.status === 404) return;
    await this.assertOk(response, 'delete backup');
  }

  async revokeTokenBestEffort(accessToken: string): Promise<void> {
    try {
      await fetch(`${REVOKE_URL}?token=${encodeURIComponent(accessToken)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      });
    } catch {
      // Best-effort revocation; caller still purges local Keystore entry.
    }
  }

  private async uploadMultipart(
    accessToken: string,
    metadata: Record<string, unknown>,
    ciphertext: Uint8Array
  ): Promise<{ id: string; name: string }> {
    const boundary = `smartsms_${Date.now()}`;
    const encoder = new TextEncoder();
    const partMeta = encoder.encode(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`
    );
    const partHeader = encoder.encode(
      `--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`
    );
    const closing = encoder.encode(`\r\n--${boundary}--`);

    const body = new Uint8Array(
      partMeta.byteLength + partHeader.byteLength + ciphertext.byteLength + closing.byteLength
    );
    let offset = 0;
    body.set(partMeta, offset);
    offset += partMeta.byteLength;
    body.set(partHeader, offset);
    offset += partHeader.byteLength;
    body.set(ciphertext, offset);
    offset += ciphertext.byteLength;
    body.set(closing, offset);

    const response = await fetch(`${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=id,name`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: body.buffer as ArrayBuffer,
    });
    await this.assertOk(response, 'upload backup');
    return (await response.json()) as { id: string; name: string };
  }

  private async uploadResumable(
    accessToken: string,
    metadata: Record<string, unknown>,
    ciphertext: Uint8Array
  ): Promise<{ id: string; name: string }> {
    const initResp = await fetch(`${DRIVE_UPLOAD_URL}?uploadType=resumable&fields=id,name`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': 'application/octet-stream',
        'X-Upload-Content-Length': String(ciphertext.byteLength),
      },
      body: JSON.stringify(metadata),
    });
    await this.assertOk(initResp, 'initiate resumable upload');

    const uploadUrl = initResp.headers.get('Location');
    if (!uploadUrl) {
      throw new DriveApiError(500, 'API_ERROR', 'Google Drive did not return a resumable upload URL.');
    }

    const bodyCopy = new Uint8Array(ciphertext.byteLength);
    bodyCopy.set(ciphertext);

    const putResp = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(bodyCopy.byteLength),
      },
      body: bodyCopy.buffer as ArrayBuffer,
    });
    await this.assertOk(putResp, 'complete resumable upload');
    return (await putResp.json()) as { id: string; name: string };
  }

  private async assertOk(response: Response, action: string): Promise<void> {
    if (response.ok) return;
    if (response.status === 401) {
      throw new DriveApiError(401, 'UNAUTHORIZED', `Google Drive authorization expired while trying to ${action}.`);
    }
    if (response.status === 429 || response.status >= 500) {
      throw new DriveApiError(response.status, 'RATE_LIMITED', `Google Drive temporarily unavailable (${response.status}) during ${action}.`);
    }
    throw new DriveApiError(response.status, 'API_ERROR', `Google Drive error (${response.status}) during ${action}.`);
  }
}
