/**
 * Postgres conformance of the verification store: re-issue replaces the open
 * challenge, attempts are spent atomically across pods (two pools on one
 * schema), a code is consumed exactly once, and the sweep deletes only what is
 * expired. Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import { createDrizzleVerificationStore } from "./verification-store";
import type { StoredChallenge, VerificationStore } from "./verification-service";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "drizzle",
);

function challenge(overrides: Partial<StoredChallenge> = {}): StoredChallenge {
  return {
    id: crypto.randomUUID(),
    purpose: "notification.chat-link",
    subject: "slack:U1",
    userId: "user-1",
    codeHash: "ab".repeat(32),
    context: { displayName: "jane" },
    attempts: 0,
    maxAttempts: 3,
    expiresAt: new Date(Date.now() + 600_000),
    ...overrides,
  };
}

describe.skipIf(!isIntegrationEnabled())("verification store (Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let podA: VerificationStore;
  let podB: VerificationStore;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    podA = createDrizzleVerificationStore({ db: testDb.openPool().db });
    podB = createDrizzleVerificationStore({ db: testDb.openPool().db });
  });

  afterAll(async () => {
    await testDb.dispose();
  });

  it("re-issue replaces the open challenge of the same purpose, subject and user", async () => {
    const first = challenge();
    await podA.upsertChallenge(first);
    await podA.spendAttempt({ id: first.id });
    const second = challenge({ codeHash: "cd".repeat(32) });
    await podB.upsertChallenge(second);
    expect(await podA.findChallenge({ id: first.id })).toBeUndefined();
    const stored = await podA.findChallenge({ id: second.id });
    expect(stored?.attempts).toBe(0);
    expect(stored?.codeHash).toBe("cd".repeat(32));
    expect(stored?.context).toEqual({ displayName: "jane" });
  });

  it("spends attempts atomically across pods and never past maxAttempts", async () => {
    const open = challenge({ subject: "slack:U2", maxAttempts: 3 });
    await podA.upsertChallenge(open);
    const spent = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        (index % 2 === 0 ? podA : podB).spendAttempt({ id: open.id }),
      ),
    );
    expect(spent.filter((value) => value !== undefined).toSorted()).toEqual([
      1, 2, 3,
    ]);
  });

  it("consumes a challenge exactly once", async () => {
    const open = challenge({ subject: "slack:U3" });
    await podA.upsertChallenge(open);
    const results = await Promise.all([
      podA.consumeChallenge({ id: open.id }),
      podB.consumeChallenge({ id: open.id }),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("sweeps expired challenges and old events only", async () => {
    const expired = challenge({
      subject: "slack:U4",
      expiresAt: new Date(Date.now() - 1000),
    });
    const live = challenge({ subject: "slack:U5" });
    await podA.upsertChallenge(expired);
    await podA.upsertChallenge(live);
    await podA.appendEvent({
      challengeId: null,
      purpose: "notification.chat-link",
      subject: "slack:U4",
      userId: "user-1",
      event: "issued",
      at: new Date(Date.now() - 100 * 24 * 3_600_000),
    });
    await podA.appendEvent({
      challengeId: live.id,
      purpose: "notification.chat-link",
      subject: "slack:U5",
      userId: "user-1",
      event: "issued",
      at: new Date(),
    });
    expect(await podA.deleteExpiredChallenges({ now: new Date() })).toBe(1);
    expect(await podA.findChallenge({ id: live.id })).toBeDefined();
    expect(
      await podA.deleteEventsBefore({
        cutoff: new Date(Date.now() - 90 * 24 * 3_600_000),
      }),
    ).toBe(1);
  });
});
