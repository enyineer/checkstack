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
  /**
   * Bearer token for the private `GET /v1/metrics` (a Worker secret, set with
   * `wrangler secret put INSIGHTS_TOKEN`). Unset disables the endpoint.
   */
  INSIGHTS_TOKEN?: string;
  /**
   * The deployed Worker version (`[version_metadata]` in wrangler.toml). It is
   * part of the edge-cache key, so a deploy never serves the previous
   * version's cached page.
   */
  CF_VERSION_METADATA?: { id: string };
}
