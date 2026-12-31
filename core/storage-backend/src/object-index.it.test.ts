import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import path from "node:path";
import {
  withTestDb,
  isIntegrationEnabled,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { createObjectIndex } from "./object-index";
import * as schema from "./schema";

const MIGRATIONS = path.join(import.meta.dir, "..", "drizzle");

describe.skipIf(!isIntegrationEnabled())("object index (integration)", () => {
  let test: TestDb<typeof schema>;

  beforeAll(async () => {
    test = await withTestDb({ schema, migrationsFolder: MIGRATIONS });
  });
  afterAll(async () => {
    await test.dispose();
  });

  it("lists every object once, also when created microseconds apart", async () => {
    const index = createObjectIndex({ db: test.db });
    // Same millisecond, different microseconds, SHA order against time order.
    for (const [sha256, micros] of [
      ["a", "000300"],
      ["b", "000200"],
      ["c", "000100"],
    ]) {
      await test.pool.query(
        `INSERT INTO storage_object (namespace, sha256, size, content_type, adapter_id, created_at)
         VALUES ('n', $1, 1, 't', 'x', $2::timestamp)`,
        [sha256, `2026-01-01 00:00:00.${micros}`],
      );
    }
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await index.list({ namespace: "n", cursor, limit: 1 });
      seen.push(...page.items.map((item) => item.sha256));
      cursor = page.nextCursor;
    } while (cursor && seen.length < 10);
    expect(seen).toEqual(["a", "b", "c"]);
  });

  it("keeps an object used since the clean-up looked, deletes an unused one", async () => {
    const index = createObjectIndex({ db: test.db });
    await index.insert({
      object: {
        namespace: "gc",
        sha256: "s",
        size: 1,
        contentType: "t",
        adapterId: "x",
      },
    });
    await Bun.sleep(20);
    // The database's clock: the stamps are its own.
    const databaseNow = async () =>
      (await test.pool.query("SELECT now() AS now")).rows[0].now as Date;
    const usedBefore = await databaseNow();
    await Bun.sleep(20);
    await index.touch({ namespace: "gc", sha256: "s" });
    let deleted = 0;
    const deleteBytes = async () => {
      deleted += 1;
    };
    const key = { namespace: "gc", sha256: "s" };
    expect(
      await index.removeUnused({ ...key, usedBefore, deleteBytes }),
    ).toBe(false);
    await Bun.sleep(20);
    expect(
      await index.removeUnused({
        ...key,
        usedBefore: await databaseNow(),
        deleteBytes,
      }),
    ).toBe(true);
    expect(deleted).toBe(1);
    expect(await index.get(key)).toBeUndefined();
  });
});
