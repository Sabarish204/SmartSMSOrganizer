import { SqlValue } from '../models/db-entities';

export interface RunResult {
  changes: number;
  lastInsertId: number | null;
}

export interface BatchStatement {
  sql: string;
  params?: readonly SqlValue[];
}

/**
 * Transport-agnostic SQLite driver contract implemented by:
 * - CapacitorSqliteDriver (Android native SQLite via @capacitor-community/sqlite)
 * - NodeSqliteDriver (Vitest / Node 22 integration & 10k-record perf tests)
 */
export interface DatabaseDriver {
  open(): Promise<void>;
  execute(sql: string): Promise<void>;
  run(sql: string, params?: readonly SqlValue[]): Promise<RunResult>;
  query<T>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
  executeBatch(statements: readonly BatchStatement[]): Promise<void>;
  beginTransaction(): Promise<void>;
  commitTransaction(): Promise<void>;
  rollbackTransaction(): Promise<void>;
  close(): Promise<void>;
}
