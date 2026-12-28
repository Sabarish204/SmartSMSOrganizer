import type { DatabaseSync as NodeDatabaseSync } from 'node:sqlite';
import { BatchStatement, DatabaseDriver, RunResult } from '../app/data-access/database/database-driver';
import { SqlValue } from '../app/data-access/models/db-entities';

/**
 * Test-only SQLite 3 driver powered by Node 22 built-in `node:sqlite`.
 * Never imported by production Angular/Android code.
 */
export class NodeSqliteDriver implements DatabaseDriver {
  private db: NodeDatabaseSync | null = null;
  private txDepth = 0;

  async open(): Promise<void> {
    if (this.db) return;
    const moduleId = ['node', 'sqlite'].join(':');
    const mod = (await import(/* @vite-ignore */ moduleId)) as {
      DatabaseSync: new (location: string) => NodeDatabaseSync;
    };
    this.db = new mod.DatabaseSync(':memory:');
  }

  private requireDb(): NodeDatabaseSync {
    if (!this.db) throw new Error('NodeSqliteDriver is not open.');
    return this.db;
  }

  async execute(sql: string): Promise<void> {
    this.requireDb().exec(sql);
  }

  async run(sql: string, params: readonly SqlValue[] = []): Promise<RunResult> {
    const stmt = this.requireDb().prepare(sql);
    const info = stmt.run(...params);
    return {
      changes: Number(info.changes ?? 0),
      lastInsertId: info.lastInsertRowid !== undefined ? Number(info.lastInsertRowid) : null,
    };
  }

  async query<T>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
    const stmt = this.requireDb().prepare(sql);
    const rows = stmt.all(...params);
    return rows.map((row: unknown) => ({ ...(row as Record<string, unknown>) }) as T);
  }

  async executeBatch(statements: readonly BatchStatement[]): Promise<void> {
    const db = this.requireDb();
    for (const st of statements) {
      if (st.params && st.params.length > 0) {
        db.prepare(st.sql).run(...st.params);
      } else {
        db.exec(st.sql);
      }
    }
  }

  async beginTransaction(): Promise<void> {
    if (this.txDepth === 0) {
      this.requireDb().exec('BEGIN IMMEDIATE;');
    } else {
      this.requireDb().exec(`SAVEPOINT sp_${this.txDepth};`);
    }
    this.txDepth += 1;
  }

  async commitTransaction(): Promise<void> {
    if (this.txDepth <= 0) return;
    this.txDepth -= 1;
    if (this.txDepth === 0) {
      this.requireDb().exec('COMMIT;');
    } else {
      this.requireDb().exec(`RELEASE SAVEPOINT sp_${this.txDepth};`);
    }
  }

  async rollbackTransaction(): Promise<void> {
    if (this.txDepth <= 0) return;
    this.txDepth -= 1;
    if (this.txDepth === 0) {
      this.requireDb().exec('ROLLBACK;');
    } else {
      this.requireDb().exec(`ROLLBACK TO SAVEPOINT sp_${this.txDepth};`);
      this.requireDb().exec(`RELEASE SAVEPOINT sp_${this.txDepth};`);
    }
  }

  async close(): Promise<void> {
    this.db?.close();
    this.db = null;
    this.txDepth = 0;
  }
}
