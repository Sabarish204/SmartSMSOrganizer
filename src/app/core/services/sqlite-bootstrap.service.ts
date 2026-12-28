import { Injectable, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite';

export type SqliteDriverState = 'uninitialized' | 'ready' | 'web-deferred' | 'error';

/**
 * Verifies Capacitor SQLite plugin availability during Phase 1 Foundation.
 * Full schema migrations, DAOs, repositories, and FTS5 arrive in Phase 3.
 */
@Injectable({ providedIn: 'root' })
export class SqliteBootstrapService {
  readonly state = signal<SqliteDriverState>('uninitialized');
  readonly platform = Capacitor.getPlatform();
  readonly isNative = Capacitor.isNativePlatform();
  private connection: SQLiteConnection | null = null;

  getConnection(): SQLiteConnection {
    if (!this.connection) {
      this.connection = new SQLiteConnection(CapacitorSQLite);
    }
    return this.connection;
  }

  async checkAvailability(): Promise<SqliteDriverState> {
    if (!this.isNative) {
      this.state.set('web-deferred');
      return 'web-deferred';
    }
    try {
      this.getConnection();
      const consistency = await CapacitorSQLite.isDatabase({ database: 'smartsms_organizer' });
      this.state.set(consistency ? 'ready' : 'error');
      return this.state();
    } catch {
      this.state.set('error');
      return 'error';
    }
  }
}
