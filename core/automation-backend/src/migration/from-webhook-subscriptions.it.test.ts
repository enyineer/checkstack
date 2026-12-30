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
import { AutomationDefinitionSchema } from "@checkstack/automation-common";
import * as schema from "../schema";
import {
  buildDefinitionFor,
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
    await testDb.db.delete(schema.automationMigrationFailures);
  });

  const convert = ({
    db = testDb.db,
    listLegacySubscriptions = async () => [subscription],
    emitHook = async () => {},
  }: {
    db?: typeof testDb.db;
    listLegacySubscriptions?: () => Promise<LegacySubscription[]>;
    emitHook?: () => Promise<void>;
  } = {}) =>
    runWebhookSubscriptionMigration({
      db,
      rpcClient: { forPlugin: () => ({ listLegacySubscriptions }) } as never,
      logger: createMockLogger(),
      emitHook,
    });
  const failures = () => testDb.db.select().from(schema.automationMigrationFailures);
  const count = async () => (await testDb.db.select().from(schema.automations)).length;

  it("converts once, and does not bring a deleted automation back", async () => {
    expect(await convert()).toMatchObject({ migrated: 1, failed: 0 });
    expect(await convert()).toMatchObject({ migrated: 0, skipped: 1 });
    expect(await count()).toBe(1);
    await testDb.db.delete(schema.automations);
    expect(await convert()).toMatchObject({ migrated: 0, skipped: 1 });
    expect(await count()).toBe(0);
  });

  it("converts a subscription once when instances start together", async () => {
    const pools = Array.from({ length: 4 }, () => testDb.openPool({ max: 2 }));
    const results = await Promise.all(pools.map(({ db }) => convert({ db })));
    expect(results.map(({ migrated }) => migrated).toSorted()).toEqual([0, 0, 0, 1]);
    expect(await count()).toBe(1);
  });

  it("fails when the subscriptions cannot be read, so that it is tried again", async () => {
    const unreachable = convert({
      listLegacySubscriptions: () => Promise.reject(new Error("connection reset")),
    });
    await expect(unreachable).rejects.toThrow("connection reset");
    expect(await count()).toBe(0);
    expect(await convert()).toMatchObject({ migrated: 1 });
  });

  it("fails when an automation could not be stored, and clears the failure once it is", async () => {
    const failing = convert({ emitHook: () => Promise.reject(new Error("outbox is locked")) });
    await expect(failing).rejects.toThrow("1 webhook subscription");
    expect(await failures()).toMatchObject([
      { subscriptionId: "sub-1", reason: "insert failed", detail: "outbox is locked" },
    ]);
    expect(await count()).toBe(0);
    expect(await convert()).toMatchObject({ migrated: 1, failed: 0 });
    expect(await failures()).toEqual([]);
  });

  it("does not fail for a subscription nobody can convert, and lists it", async () => {
    const unknown = { ...subscription, providerId: "gone.provider" };
    expect(await convert({ listLegacySubscriptions: async () => [unknown] })).toMatchObject({
      migrated: 0,
      failed: 1,
    });
    expect(await failures()).toMatchObject([{ reason: "unsupported provider" }]);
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

  it("migration 0026 makes converted automations deliver every event, and leaves others alone", async () => {
    const built = buildDefinitionFor(subscription);
    if (!built.ok) throw new Error(built.reason);
    // What earlier releases stored, before and after `concurrency_scope` existed.
    const single = { ...built.definition, mode: "single" as const, max_runs: 10 };
    const { concurrency_scope: _scope, ...oldest } = single;
    const wait = AutomationDefinitionSchema.parse({
      name: "x",
      triggers: [{ event: "a.b" }],
      actions: [{ sequence: [{ delay: { seconds: 5 } }] }],
    }).actions;
    const rows = {
      converted: { managedBy: "migrated-subscription:1", definition: single },
      oldest: {
        managedBy: "migrated-subscription:2",
        definition: oldest as typeof single,
      },
      perContext: {
        managedBy: "migrated-subscription:3",
        definition: { ...single, concurrency_scope: "context_key" as const },
      },
      waits: {
        managedBy: "migrated-subscription:4",
        definition: { ...single, actions: [...single.actions, ...wait] },
      },
      restart: {
        managedBy: "migrated-subscription:5",
        definition: { ...single, mode: "restart" as const },
      },
      own: { managedBy: null, definition: single },
    };
    await testDb.db
      .insert(schema.automations)
      .values(Object.entries(rows).map(([name, row]) => ({ name, ...row })));
    await testDb.pool.query(
      readFileSync(join(migrationsFolder, "0026_chief_storm.sql"), "utf8"),
    );
    const stored = await testDb.db.select().from(schema.automations);
    const modes = Object.fromEntries(
      stored.map(({ name, definition }) => [name, [definition.mode, definition.max_runs]]),
    );
    expect(modes).toEqual({
      converted: ["parallel", 1000],
      oldest: ["parallel", 1000],
      perContext: ["single", 10],
      waits: ["single", 10],
      restart: ["restart", 10],
      own: ["single", 10],
    });
    expect(stored.find(({ name }) => name === "converted")?.definition).toEqual(built.definition);
  });
});
