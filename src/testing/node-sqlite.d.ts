declare module 'node:sqlite' {
  export interface RunResultInfo {
    changes?: number | bigint;
    lastInsertRowid?: number | bigint;
  }

  export interface StatementSync {
    run(...params: (string | number | null)[]): RunResultInfo;
    all(...params: (string | number | null)[]): unknown[];
  }

  export class DatabaseSync {
    constructor(location: string);
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
    close(): void;
  }
}
