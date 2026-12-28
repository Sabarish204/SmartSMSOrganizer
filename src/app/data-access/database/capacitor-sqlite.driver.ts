import { CapacitorSQLite, SQLiteConnection, SQLiteDBConnection } from '@capacitor-community/sqlite';
import { SqlValue } from '../models/db-entities';
import { BatchStatement, DatabaseDriver, RunResult } from './database-driver';

export const DB_NAME = 'smartsms_organizer';

/**
 * Native Android SQLite driver backed by @capacitor-community/sqlite.
 */
export class CapacitorSqliteDriver implements DatabaseDriver {
  private readonly sqlite = new SQLiteConnection(CapacitorSQLite);
  private db: SQLiteDBConnection | null = null;

  async open(): Promise<void> {
    if (this.db) return;

    const consistency = await this.sqlite.checkConnectionsConsistency();
    const isConn = await this.sqlite.isConnection(DB_NAME, false);

    if (consistency.result && isConn.result) {
      this.db = await this.sqlite.retrieveConnection(DB_NAME, false);
    } else {
      this.db = await this.sqlite.createConnection(DB_NAME, false, 'no-encryption', 1, false);
    }

    await this.db.open();
  }

  private requireDb(): SQLiteDBConnection {
    if (!this.db) {
      throw new Error('SQLite database connection is not open.');
    }
    return this.db;
  }

  async execute(sql: string): Promise<void> {
    await this.requireDb().execute(sql, false);
  }

  async run(sql: string, params: readonly SqlValue[] = []): Promise<RunResult> {
    const res = await this.requireDb().run(sql, [...params], false);
    return {
      changes: res.changes?.changes ?? 0,
      lastInsertId: res.changes?.lastId ?? null,
    };
  }

  async query<T>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
    const res = await this.requireDb().query(sql, [...params]);
    return (res.values ?? []) as T[];
  }

  async executeBatch(statements: readonly BatchStatement[]): Promise<void> {
    if (statements.length === 0) return;
    await this.requireDb().executeSet(
      statements.map((st) => ({
        statement: st.sql,
        values: st.params ? [...st.params] : [],
      })),
      false
    );
  }

  async beginTransaction(): Promise<void> {
    await this.requireDb().beginTransaction();
  }

  async commitTransaction(): Promise<void> {
    await this.requireDb().commitTransaction();
  }

  async rollbackTransaction(): Promise<void> {
    await this.requireDb().rollbackTransaction();
  }

  async close(): Promise<void> {
    if (!this.db) return;
    await this.sqlite.closeConnection(DB_NAME, false);
    this.db = null;
  }
}
