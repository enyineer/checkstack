import { Database } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { D1Like, D1StatementLike } from "./d1";

type SqlValue = string | number | null;

class FakeStatement implements D1StatementLike {
  constructor(
    private readonly db: Database,
    private readonly query: string,
    private readonly values: SqlValue[] = [],
  ) {}

  bind(...values: unknown[]): D1StatementLike {
    return new FakeStatement(this.db, this.query, values as SqlValue[]);
  }
  async run(): Promise<unknown> {
    this.db.query(this.query).run(...this.values);
    return { success: true };
  }
  async first<T>(): Promise<T | null> {
    return (this.db.query(this.query).get(...this.values) as T | null) ?? null;
  }
  async all<T>(): Promise<{ results: T[] }> {
    return { results: this.db.query(this.query).all(...this.values) as T[] };
  }
}

export interface FakeD1 extends D1Like {
  raw: Database;
}

/** An in-memory D1 stand-in on SQLite, with the real migrations applied. */
export function createFakeD1(): FakeD1 {
  const raw = new Database(":memory:");
  const dir = path.join(import.meta.dir, "..", "migrations");
  for (const file of readdirSync(dir).toSorted()) {
    if (file.endsWith(".sql")) raw.exec(readFileSync(path.join(dir, file), "utf8"));
  }
  return {
    raw,
    prepare: (query) => new FakeStatement(raw, query),
    async batch(statements) {
      const results: unknown[] = [];
      raw.exec("BEGIN");
      try {
        for (const statement of statements) results.push(await statement.run());
        raw.exec("COMMIT");
      } catch (error) {
        raw.exec("ROLLBACK");
        throw error;
      }
      return results;
    },
  };
}
