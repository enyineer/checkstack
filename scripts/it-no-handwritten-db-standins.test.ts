import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { Glob } from "bun";

/**
 * An integration test that casts a hand-written object literal to the
 * database type (`{ select: ... } as unknown as SafeDatabase<...>`) silently
 * drifts from the real surface: production code moved its writes into
 * `db.transaction(...)` and the stand-in, which the compiler never checked,
 * crashed with "db.transaction is not a function" only in the integration lane.
 *
 * A stand-in must go through `withTransactionMock(...)` (it adds the
 * `transaction` passthrough every scoped database has), or the test must use a
 * real database from `withTestDb`. A `drizzle(pool)` or `testDb.db` cast is a
 * real database and is not flagged.
 */
const ROOT = path.resolve(import.meta.dir, "..");

/** `}` (an object literal) cast straight to a database type. */
const LITERAL_DB_CAST =
  /\}\s*as\s+unknown\s+as\s+(?:SafeDatabase|Db|ScopedDb)\b/;

export function findHandWrittenDbStandIns({
  source,
}: {
  source: string;
}): number[] {
  const hits: number[] = [];
  const lines = source.split("\n");
  for (const [index, line] of lines.entries()) {
    // The cast may sit on the closing line of the literal or on the next one.
    const joined = `${line}\n${lines[index + 1] ?? ""}`;
    if (LITERAL_DB_CAST.test(line) || (/\}\s*$/.test(line) && LITERAL_DB_CAST.test(joined))) {
      hits.push(index + 1);
    }
  }
  return [...new Set(hits)];
}

describe("integration tests never cast a hand-written object to the database type", () => {
  it("detects the pattern that broke verifyCustomDomain", () => {
    const bad = [
      "const db = {",
      "  select: () => ({}),",
      "} as unknown as SafeDatabase<typeof schema>;",
    ].join("\n");
    const wrapped = [
      "const db = withTransactionMock({",
      "  select: () => ({}),",
      "}) as unknown as SafeDatabase<typeof schema>;",
    ].join("\n");
    const real = "const db = drizzle(pool, { schema }) as unknown as SafeDatabase<typeof schema>;";
    expect(findHandWrittenDbStandIns({ source: bad })).toEqual([3]);
    expect(findHandWrittenDbStandIns({ source: wrapped })).toEqual([]);
    expect(findHandWrittenDbStandIns({ source: real })).toEqual([]);
  });

  it("no *.it.test.ts has one", () => {
    const files = [
      ...new Glob("{core,plugins}/**/*.it.test.ts").scanSync({ cwd: ROOT }),
    ].filter((file) => !file.includes("node_modules"));
    const offenders = files.flatMap((file) =>
      findHandWrittenDbStandIns({
        source: readFileSync(path.join(ROOT, file), "utf8"),
      }).map((line) => `${file}:${line}`),
    );
    expect(offenders).toEqual([]);
  });
});
