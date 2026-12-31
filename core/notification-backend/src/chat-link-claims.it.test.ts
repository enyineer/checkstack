/**
 * GUARD (real Postgres): the team channel chat-link claim store (L4). A claim
 * is shared across pods, a later claim replaces an earlier one, it is spent
 * exactly once (two concurrent clicks cannot both take it), and an expired
 * claim is never handed out.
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
import { createInteractionStore } from "./interaction-stores";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const QID = "notification-slack.slack";

describe.skipIf(!isIntegrationEnabled())("chat-link claims (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb.dispose();
  });

  const now = new Date();
  const later = new Date(now.getTime() + 60_000);

  it("a later claim replaces an earlier one, and it is spent once across stores", async () => {
    const podA = createInteractionStore({ db: testDb.db });
    const podB = createInteractionStore({ db: testDb.db });
    await podA.claimChatLink({ strategyQualifiedId: QID, externalUserId: "U1", userId: "mallory", expiresAt: later });
    await podA.claimChatLink({ strategyQualifiedId: QID, externalUserId: "U1", userId: "ada", expiresAt: later });
    const taken = await Promise.all([
      podA.takeChatLinkClaim({ strategyQualifiedId: QID, externalUserId: "U1", now }),
      podB.takeChatLinkClaim({ strategyQualifiedId: QID, externalUserId: "U1", now }),
    ]);
    expect(taken.filter(Boolean)).toEqual(["ada"]);
  });

  it("an expired claim is never handed out and is pruned", async () => {
    const store = createInteractionStore({ db: testDb.db });
    await store.claimChatLink({
      strategyQualifiedId: QID,
      externalUserId: "U2",
      userId: "ada",
      expiresAt: new Date(now.getTime() - 1),
    });
    expect(await store.takeChatLinkClaim({ strategyQualifiedId: QID, externalUserId: "U2", now })).toBeUndefined();
    await store.pruneExpired({ now });
    expect(await testDb.db.select().from(schema.notificationChatLinkClaims)).toHaveLength(0);
  });
});
