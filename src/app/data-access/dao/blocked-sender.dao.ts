import { Injectable, inject } from '@angular/core';
import { DatabaseService } from '../database/database.service';
import { BlockedSenderRow } from '../models/db-entities';
import { normalizeAddress } from '../utils/dedup.util';

@Injectable({ providedIn: 'root' })
export class BlockedSenderDao {
  private readonly db = inject(DatabaseService);

  async block(addressRaw: string, reason: string | null = null): Promise<void> {
    const norm = normalizeAddress(addressRaw);
    await this.db.run(
      `INSERT OR IGNORE INTO blocked_senders (address_raw, address_normalized, reason, blocked_at)
       VALUES (?, ?, ?, ?)`,
      [addressRaw.trim(), norm, reason, Date.now()]
    );
  }

  async unblockById(id: number): Promise<void> {
    await this.db.run('DELETE FROM blocked_senders WHERE id = ?', [id]);
  }

  async isBlocked(address: string): Promise<boolean> {
    const norm = normalizeAddress(address);
    const rows = await this.db.query<{ id: number }>(
      'SELECT id FROM blocked_senders WHERE address_normalized = ?',
      [norm]
    );
    return rows.length > 0;
  }

  findAll(): Promise<BlockedSenderRow[]> {
    return this.db.query<BlockedSenderRow>('SELECT * FROM blocked_senders ORDER BY blocked_at DESC');
  }
}
