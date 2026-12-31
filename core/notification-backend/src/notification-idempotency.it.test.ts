/**
 * GUARD (real Postgres): a retried `notifyFollowers` with the same
 * `idempotencyKey` inserts no second row for a user who already has it, so
 * only newly inserted rows go on to signals and external channels. This is
 * what makes "crash between send and outbox stamp" safe for problems.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "./schema";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");

describe.skipIf(!isIntegrationEnabled())("notification idempotency key (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb.dispose();
  });

  const send = (userIds: string[], idempotencyKey: string | null) =>
    testDb.db
      .insert(schema.notifications)
      .values(userIds.map((userId) => ({ userId, title: "t", body: "b", idempotencyKey })))
      .onConflictDoNothing()
      .returning({ userId: schema.notifications.userId });

  it("a retry with the same key reaches only users who did not get it yet", async () => {
    expect((await send(["u1"], "problem:p:1")).map((r) => r.userId)).toEqual(["u1"]);
    expect((await send(["u1", "u2"], "problem:p:1")).map((r) => r.userId)).toEqual(["u2"]);
    expect(await send(["u1", "u2"], "problem:p:1")).toEqual([]);
  });

  it("a different key, or no key, always inserts", async () => {
    expect(await send(["u1"], "problem:p:2")).toHaveLength(1);
    expect(await send(["u1"], null)).toHaveLength(1);
    expect(await send(["u1"], null)).toHaveLength(1);
  });
});
