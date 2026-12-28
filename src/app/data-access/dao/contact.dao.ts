import { Injectable, inject } from '@angular/core';
import { DatabaseService } from '../database/database.service';
import { ContactRow } from '../models/db-entities';

@Injectable({ providedIn: 'root' })
export class ContactDao {
  private readonly db = inject(DatabaseService);

  async upsert(contact: ContactRow): Promise<void> {
    await this.db.run(
      `INSERT INTO contacts (id, phone_raw, phone_normalized, display_name, photo_uri, is_business_sender, last_synced_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(phone_normalized) DO UPDATE SET
         display_name = excluded.display_name,
         photo_uri = excluded.photo_uri,
         is_business_sender = excluded.is_business_sender,
         last_synced_at = excluded.last_synced_at`,
      [
        contact.id,
        contact.phone_raw,
        contact.phone_normalized,
        contact.display_name,
        contact.photo_uri,
        contact.is_business_sender,
        contact.last_synced_at,
      ]
    );
  }

  async findByNormalizedPhone(phoneNormalized: string): Promise<ContactRow | null> {
    const rows = await this.db.query<ContactRow>(
      'SELECT * FROM contacts WHERE phone_normalized = ?',
      [phoneNormalized]
    );
    return rows[0] ?? null;
  }
}
