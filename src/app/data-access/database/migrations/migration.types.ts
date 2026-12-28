import { BatchStatement } from '../database-driver';

export interface DatabaseMigration {
  version: number;
  name: string;
  statements: readonly BatchStatement[];
  ftsStatements?: readonly string[];
}
