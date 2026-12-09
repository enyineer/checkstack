/**
 * The subset of the D1 API this Worker uses. `D1Database` satisfies it
 * structurally, and tests implement it on top of an in-memory SQLite.
 */
export interface D1StatementLike {
  bind(...values: unknown[]): D1StatementLike;
  run(): Promise<unknown>;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
}

export interface D1Like {
  prepare(query: string): D1StatementLike;
  batch(statements: D1StatementLike[]): Promise<unknown[]>;
}

export interface Env {
  DB: D1Like;
}
