/**
 * GUARD (real Postgres): the external-audience claims are durable and shared,
 * so a retried `notifyFollowers` (same key) reaches no sink twice on any pod,
 * while a failed send releases its claim and a later retry attempts it again.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { createAudienceDispatchClaims } from "./audience-dispatch";
import * as schema from "./schema";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");

describe.skipIf(!isIntegrationEnabled())("audience dispatch claims (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb.dispose();
  });

  it("claims per (resource type, key): a retried pair is not fresh, a different pair is", async () => {
    const claims = createAudienceDispatchClaims({ db: testDb.db });
    expect(await claims.claim({ resourceType: "a.type", idempotencyKey: "k" })).toBe(true);
    expect(await claims.claim({ resourceType: "a.type", idempotencyKey: "k" })).toBe(false);
    // A different sink (resource type) claims the same key on its own.
    expect(await claims.claim({ resourceType: "b.type", idempotencyKey: "k" })).toBe(true);
    // A different key on the same sink claims on its own.
    expect(await claims.claim({ resourceType: "a.type", idempotencyKey: "k2" })).toBe(true);
  });

  it("a released claim is claimable again, so a failed send is retried", async () => {
    const claims = createAudienceDispatchClaims({ db: testDb.db });
    expect(await claims.claim({ resourceType: "c.type", idempotencyKey: "k" })).toBe(true);
    await claims.release({ resourceType: "c.type", idempotencyKey: "k" });
    expect(await claims.claim({ resourceType: "c.type", idempotencyKey: "k" })).toBe(true);
  });

  it("prune drops claims older than the window", async () => {
    const claims = createAudienceDispatchClaims({ db: testDb.db });
    await claims.claim({ resourceType: "d.type", idempotencyKey: "k" });
    await claims.prune({ before: new Date(Date.now() + 1000) });
    expect(await claims.claim({ resourceType: "d.type", idempotencyKey: "k" })).toBe(true);
  });
});
