import { Injectable, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { SqlValue } from '../models/db-entities';
import { CapacitorSqliteDriver } from './capacitor-sqlite.driver';
import { BatchStatement, DatabaseDriver, RunResult } from './database-driver';
import { ALL_MIGRATIONS } from './migrations/001_initial_schema';
import { MigrationSummary, runMigrations } from './migrations/migration-runner';

export type DatabaseStatus = 'uninitialized' | 'ready' | 'web-deferred' | 'error';

/**
 * Central SQLite lifecycle manager enforcing WAL PRAGMAs, foreign keys,
 * transactional integrity, checksummed migrations, and FTS5 capability detection.
 */
@Injectable({ providedIn: 'root' })
export class DatabaseService {
  readonly status = signal<DatabaseStatus>('uninitialized');
  readonly schemaVersion = signal(0);
  readonly fts5Enabled = signal(false);
  readonly lastError = signal<string | null>(null);

  private driver: DatabaseDriver | null = null;
  private initPromise: Promise<MigrationSummary | null> | null = null;

  async initialize(customDriver?: DatabaseDriver): Promise<MigrationSummary | null> {
    if (customDriver) {
      this.driver = customDriver;
      this.initPromise = this.openAndMigrate();
      return this.initPromise;
    }

    if (this.initPromise) {
      return this.initPromise;
    }

    if (!Capacitor.isNativePlatform()) {
      this.status.set('web-deferred');
      return null;
    }

    this.driver = new CapacitorSqliteDriver();
    this.initPromise = this.openAndMigrate();
    return this.initPromise;
  }

  private async openAndMigrate(): Promise<MigrationSummary> {
    this.lastError.set(null);
    try {
      const driver = this.requireDriver();
      await driver.open();
      await this.applyPragmas(driver);
      const summary = await runMigrations(driver, ALL_MIGRATIONS);
      this.schemaVersion.set(summary.currentVersion);
      this.fts5Enabled.set(summary.fts5Enabled);
      this.status.set('ready');
      return summary;
    } catch (err) {
      this.status.set('error');
      this.lastError.set(err instanceof Error ? err.message : String(err));
      this.initPromise = null;
      throw err;
    }
  }

  private async applyPragmas(driver: DatabaseDriver): Promise<void> {
    const pragmas = [
      'PRAGMA foreign_keys = ON;',
      'PRAGMA journal_mode = WAL;',
      'PRAGMA synchronous = NORMAL;',
      'PRAGMA temp_store = MEMORY;',
      'PRAGMA cache_size = -16000;',
    ];
    for (const stmt of pragmas) {
      try {
        await driver.execute(stmt);
      } catch {
        // Android CapacitorSQLite may reject journal_mode PRAGMA via execute(); continue safely.
      }
    }
  }

  requireDriver(): DatabaseDriver {
    if (!this.driver) {
      throw new Error('DatabaseService is not initialized.');
    }
    return this.driver;
  }

  async run(sql: string, params?: readonly SqlValue[]): Promise<RunResult> {
    return this.requireDriver().run(sql, params);
  }

  async query<T>(sql: string, params?: readonly SqlValue[]): Promise<T[]> {
    return this.requireDriver().query<T>(sql, params);
  }

  async execute(sql: string): Promise<void> {
    return this.requireDriver().execute(sql);
  }

  async executeBatch(statements: readonly BatchStatement[]): Promise<void> {
    return this.requireDriver().executeBatch(statements);
  }

  async inTransaction<T>(work: () => Promise<T>): Promise<T> {
    const driver = this.requireDriver();
    await driver.beginTransaction();
    try {
      const result = await work();
      await driver.commitTransaction();
      return result;
    } catch (err) {
      await driver.rollbackTransaction();
      throw err;
    }
  }

  async rebuildFtsIndex(): Promise<void> {
    if (!this.fts5Enabled()) return;
    await this.execute("INSERT INTO sms_fts(sms_fts) VALUES('rebuild');");
  }

  async close(): Promise<void> {
    if (this.driver) {
      await this.driver.close();
      this.driver = null;
    }
    this.initPromise = null;
    this.status.set('uninitialized');
  }
}
