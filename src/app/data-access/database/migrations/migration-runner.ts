import { SchemaMigrationRow } from '../../models/db-entities';
import { fnv1aFallbackHex } from '../../utils/dedup.util';
import { DatabaseDriver } from '../database-driver';
import { DatabaseMigration } from './migration.types';

export interface MigrationSummary {
  appliedVersions: number[];
  currentVersion: number;
  fts5Enabled: boolean;
}

export async function runMigrations(
  driver: DatabaseDriver,
  migrations: readonly DatabaseMigration[]
): Promise<MigrationSummary> {
  await driver.execute(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      checksum TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    )
  `);

  const appliedRows = await driver.query<SchemaMigrationRow>(
    'SELECT version, name, checksum, applied_at FROM schema_migrations ORDER BY version ASC'
  );
  const appliedVersionsSet = new Set(appliedRows.map((r) => r.version));
  const sorted = [...migrations].sort((a, b) => a.version - b.version);

  const newlyApplied: number[] = [];
  let fts5Enabled = await detectFts5(driver);

  for (const migration of sorted) {
    if (appliedVersionsSet.has(migration.version)) {
      continue;
    }

    const checksum = fnv1aFallbackHex(
      migration.statements.map((s) => s.sql).join('\n')
    );

    await driver.beginTransaction();
    try {
      await driver.executeBatch(migration.statements);
      await driver.run(
        'INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)',
        [migration.version, migration.name, checksum, Date.now()]
      );
      await driver.commitTransaction();
      newlyApplied.push(migration.version);
    } catch (err) {
      await driver.rollbackTransaction();
      throw err;
    }

    if (migration.ftsStatements?.length) {
      try {
        for (const ftsSql of migration.ftsStatements) {
          await driver.execute(ftsSql);
        }
        fts5Enabled = true;
      } catch {
        // Gracefully fall back to indexed LIKE queries if SQLite lacks FTS5.
        fts5Enabled = false;
      }
    }
  }

  if (!fts5Enabled) {
    fts5Enabled = await detectFts5(driver);
  }

  const maxVersion = sorted.length > 0 ? sorted[sorted.length - 1].version : 0;
  return {
    appliedVersions: newlyApplied,
    currentVersion: maxVersion,
    fts5Enabled,
  };
}

async function detectFts5(driver: DatabaseDriver): Promise<boolean> {
  try {
    const rows = await driver.query<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sms_fts'"
    );
    return rows.length > 0;
  } catch {
    return false;
  }
}
