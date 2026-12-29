/**
 * The conversion of webhook subscriptions against a REAL Postgres: a converted
 * automation that somebody deleted stays deleted, also when it was converted by
 * a release that kept no record of it.
 *
 * Gated on CHECKSTACK_IT, like the other `*.it.test.ts` files here.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createMockLogger,
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import {
  runWebhookSubscriptionMigration,
  type LegacySubscription,
} from "./from-webhook-subscriptions";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "../..", "drizzle");

const subscription: LegacySubscription = {
  id: "sub-1",
  name: "Post incidents",
  providerId: "integration-webhook.webhook",
  providerConfig: { url: "https://hooks.example.com/x", method: "POST" },
  eventId: "incident.incident.created",
  enabled: true,
};

let testDb: TestDb<typeof schema>;

describe.skipIf(!isIntegrationEnabled())("webhook subscription conversion", () => {
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb?.dispose();
  });
  beforeEach(async () => {
    await testDb.db.delete(schema.automations);
    await testDb.db.delete(schema.automationConvertedSubscriptions);
  });

  const convert = () =>
    runWebhookSubscriptionMigration({
      db: testDb.db,
      rpcClient: {
        forPlugin: () => ({ listLegacySubscriptions: async () => [subscription] }),
      } as never,
      logger: createMockLogger(),
      emitHook: async () => {},
    });
  const count = async () => (await testDb.db.select().from(schema.automations)).length;

  it("converts once, and does not bring a deleted automation back", async () => {
    expect(await convert()).toMatchObject({ migrated: 1, failed: 0 });
    expect(await convert()).toMatchObject({ migrated: 0, skipped: 1 });
    expect(await count()).toBe(1);
    await testDb.db.delete(schema.automations);
    expect(await convert()).toMatchObject({ migrated: 0, skipped: 1 });
    expect(await count()).toBe(0);
  });

  it("records an automation an older replica converted", async () => {
    await convert();
    await testDb.db.delete(schema.automationConvertedSubscriptions);
    await convert();
    await testDb.db.delete(schema.automations);
    await convert();
    expect(await count()).toBe(0);
  });

  it("migration 0025 records what was converted before", async () => {
    await convert();
    await testDb.db.delete(schema.automationConvertedSubscriptions);
    const seed = readFileSync(join(migrationsFolder, "0025_slimy_lester.sql"), "utf8")
      .split("--> statement-breakpoint")
      .find((statement) => statement.includes("INSERT INTO"));
    if (!seed) throw new Error("migration 0025 has no seed");
    await testDb.pool.query(seed);
    expect(
      (await testDb.db.select().from(schema.automationConvertedSubscriptions)).map(
        ({ subscriptionId }) => subscriptionId,
      ),
    ).toEqual(["sub-1"]);
  });
});
