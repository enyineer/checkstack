/**
 * What deleting a person removes, against a REAL Postgres: the messages go by
 * the foreign key, which a fake cannot show.
 *
 * Gated on CHECKSTACK_IT, like the other `*.it.test.ts` files here.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { deleteUserData } from "./user-data-cleanup";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");

let testDb: TestDb<typeof schema>;

describe.skipIf(!isIntegrationEnabled())("deleted user's AI data", () => {
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb?.dispose();
  });

  it("removes their chats and own memories, and nothing shared or foreign", async () => {
    const { db } = testDb;
    for (const userId of ["gone", "stays"]) {
      await db.insert(schema.aiConversations).values({ id: `c-${userId}`, userId });
      await db
        .insert(schema.aiMessages)
        .values({ conversationId: `c-${userId}`, role: "user", content: { text: "hi" } });
      await db.insert(schema.aiMemory).values({
        ownerId: userId,
        scope: "user",
        recallHint: "mine",
        content: userId,
      });
    }
    await db.insert(schema.aiMemory).values({
      ownerId: "gone",
      scope: "system",
      systemId: "shop",
      recallHint: "shop",
      content: "shared",
    });

    await deleteUserData({ db, userId: "gone" });
    await deleteUserData({ db, userId: "gone" });

    expect((await db.select().from(schema.aiConversations)).map((c) => c.userId)).toEqual(["stays"]);
    expect(await db.select().from(schema.aiMessages)).toHaveLength(1);
    expect((await db.select().from(schema.aiMemory)).map((m) => m.content).toSorted()).toEqual([
      "shared",
      "stays",
    ]);
  });
});
