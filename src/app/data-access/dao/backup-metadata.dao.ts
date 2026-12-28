import { Injectable, inject } from '@angular/core';
import { DatabaseService } from '../database/database.service';
import { BackupMetadataRow } from '../models/db-entities';

@Injectable({ providedIn: 'root' })
export class BackupMetadataDao {
  private readonly db = inject(DatabaseService);

  async upsert(row: BackupMetadataRow): Promise<void> {
    await this.db.run(
      `INSERT INTO backup_metadata (
        id, drive_file_id, schema_version, app_version, backup_type, status,
        size_bytes, message_count, sha256_ciphertext, encryption_alg, key_id,
        error_message, started_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        drive_file_id = excluded.drive_file_id,
        status = excluded.status,
        size_bytes = excluded.size_bytes,
        message_count = excluded.message_count,
        sha256_ciphertext = excluded.sha256_ciphertext,
        error_message = excluded.error_message,
        completed_at = excluded.completed_at`,
      [
        row.id,
        row.drive_file_id,
        row.schema_version,
        row.app_version,
        row.backup_type,
        row.status,
        row.size_bytes,
        row.message_count,
        row.sha256_ciphertext,
        row.encryption_alg,
        row.key_id,
        row.error_message,
        row.started_at,
        row.completed_at,
      ]
    );
  }

  findRecent(limit = 30): Promise<BackupMetadataRow[]> {
    return this.db.query<BackupMetadataRow>(
      'SELECT * FROM backup_metadata ORDER BY started_at DESC LIMIT ?',
      [limit]
    );
  }

  async findLastSuccessful(): Promise<BackupMetadataRow | null> {
    const rows = await this.db.query<BackupMetadataRow>(
      "SELECT * FROM backup_metadata WHERE status = 'success' ORDER BY completed_at DESC LIMIT 1"
    );
    return rows[0] ?? null;
  }
}
