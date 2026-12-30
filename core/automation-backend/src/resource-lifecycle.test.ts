import { describe, expect, it } from "bun:test";
import { coreHooks, type EmitHookFn } from "@checkstack/backend-api";
import { AutomationDefinitionSchema, automationResourceTypes } from "@checkstack/automation-common";

import {
  createRecordingAutomationStore,
  createTestWrites,
  RECORDED_TX,
} from "./automation-writes.test-fakes";
import { reconcileAutomation, deleteAutomationEntity, GITOPS_MANAGED_BY } from "./gitops-kinds";
import { DEFINITION_UPGRADES, runDefinitionUpgradeMigration } from "./migration/definition-upgrades";
import { runWebhookSubscriptionMigration } from "./migration/from-webhook-subscriptions";

const TYPE = automationResourceTypes.automation;

interface Emitted {
  hook: string;
  payload: unknown;
}

function spy() {
  const emitted: Emitted[] = [];
  /** The `tx` each emission was recorded through, in order. */
  const txs: unknown[] = [];
  const emitHook = (async ({
    hook,
    payload,
    tx,
  }: {
    hook: { id: string };
    payload: unknown;
    tx?: unknown;
  }) => {
    emitted.push({ hook: hook.id, payload });
    txs.push(tx);
  }) as unknown as EmitHookFn;
  return { emitted, txs, emitHook };
}

const definition = AutomationDefinitionSchema.parse({
  name: "Notify",
  triggers: [{ event: "incident.created" }],
  conditions: [],
  actions: [{ action: "automation.log", config: { message: "hi" } }],
  mode: "single",
  max_runs: 10,
});

function harness() {
  const store = createRecordingAutomationStore();
  const { emitted, txs, emitHook } = spy();
  const writes = createTestWrites({ automationStore: store, emitHook });
  return { store, writes, emitted, txs };
}

describe("automation write path announces core.resource.*", () => {
  it("create emits created with the new id, through the store's transaction", async () => {
    const { writes, emitted, txs } = harness();
    const { automation: created } = await writes.create({
      input: { name: "A", status: "enabled", definition, runAs: null },
    });
    expect(emitted).toEqual([
      { hook: coreHooks.resourceCreated.id, payload: { resourceType: TYPE, ids: [created.id] } },
    ]);
    expect(txs).toEqual([RECORDED_TX]);
  });

  it("update emits updated with the fields the caller set", async () => {
    const { writes, emitted, txs } = harness();
    const { automation: created } = await writes.create({
      input: { name: "A", status: "enabled", definition, runAs: null },
    });
    emitted.length = 0;
    txs.length = 0;
    await writes.update({ input: { id: created.id, name: "B", group: "ops" } });
    expect(txs).toEqual([RECORDED_TX]);
    expect(emitted).toEqual([
      {
        hook: coreHooks.resourceUpdated.id,
        payload: { resourceType: TYPE, ids: [created.id], changedFields: ["name", "group"] },
      },
    ]);
  });

  it("update of a missing automation emits nothing", async () => {
    const { writes, emitted } = harness();
    expect(await writes.update({ input: { id: "nope", name: "x" } })).toBeUndefined();
    expect(emitted).toEqual([]);
  });

  it("delete emits deleted; deleting a missing id or a row not managed by the caller emits nothing", async () => {
    const { writes, emitted, txs } = harness();
    const { automation: created } = await writes.create({
      input: { name: "A", status: "enabled", definition, runAs: null, managedBy: "other" },
    });
    emitted.length = 0;
    expect(await writes.delete({ id: "missing" })).toBe(false);
    expect(await writes.delete({ id: created.id, onlyIfManagedBy: GITOPS_MANAGED_BY })).toBe(false);
    expect(emitted).toEqual([]);
    txs.length = 0;
    expect(await writes.delete({ id: created.id })).toBe(true);
    expect(emitted).toEqual([
      { hook: coreHooks.resourceDeleted.id, payload: { resourceType: TYPE, ids: [created.id] } },
    ]);
    expect(txs).toEqual([RECORDED_TX]);
  });

  it("toggle emits updated [status] only when the status changed", async () => {
    const { writes, emitted, txs } = harness();
    const { automation: created } = await writes.create({
      input: { name: "A", status: "enabled", definition, runAs: null },
    });
    emitted.length = 0;
    await writes.toggle({ id: created.id, enabled: true });
    expect(emitted).toEqual([]);
    txs.length = 0;
    await writes.toggle({ id: created.id, enabled: false });
    expect(txs).toEqual([RECORDED_TX]);
    expect(emitted).toEqual([
      {
        hook: coreHooks.resourceUpdated.id,
        payload: { resourceType: TYPE, ids: [created.id], changedFields: ["status"] },
      },
    ]);
    expect(await writes.toggle({ id: "missing", enabled: true })).toBeUndefined();
  });

  it("a rejected draft (invalid run-as) emits nothing", async () => {
    const { writes, emitted } = harness();
    await expect(
      writes.create({
        input: { name: "A", status: "enabled", definition, runAs: "no-such-app" },
      }),
    ).rejects.toThrow();
    expect(emitted).toEqual([]);
  });

  it("an announcement failure is surfaced, never swallowed (the outbox insert is the only thing that can fail)", async () => {
    const store = createRecordingAutomationStore();
    const writes = createTestWrites({
      automationStore: store,
      emitHook: async () => {
        throw new Error("queue down");
      },
    });
    await expect(
      writes.create({
        input: { name: "A", status: "enabled", definition, runAs: null },
      }),
    ).rejects.toThrow("queue down");
    // The hook failed inside the store's transaction: the row was not kept.
    expect(store.rows.size).toBe(0);
  });
});

describe("GitOps sync announces through the same write path", () => {
  const logger = { info: () => {} };
  const spec = { ...definition, name: "Notify on incident" };

  it("reconcile create then update, and prune, emit created, updated, deleted", async () => {
    const { writes, emitted } = harness();
    const first = await reconcileAutomation({
      writes,
      entity: { metadata: { name: "notify" }, spec: spec as never },
      logger,
    });
    await reconcileAutomation({
      writes,
      entity: { metadata: { name: "notify", title: "Renamed" }, spec: spec as never },
      existingEntityId: first.entityId,
      logger,
    });
    await deleteAutomationEntity({ writes, entityId: first.entityId, logger });
    expect(emitted.map((e) => e.hook)).toEqual([
      coreHooks.resourceCreated.id,
      coreHooks.resourceUpdated.id,
      coreHooks.resourceDeleted.id,
    ]);
    for (const e of emitted) {
      expect((e.payload as { resourceType: string }).resourceType).toBe(TYPE);
    }
  });
});

describe("migrations announce the rows they write", () => {
  it("the boot definition upgrade announces the rewritten rows as updated [definition]", async () => {
    const before = DEFINITION_UPGRADES[0]!.example.before;
    const rows = [
      { id: "a", name: "a", managedBy: null, definition: before },
      { id: "current", name: "c", managedBy: null, definition: DEFINITION_UPGRADES.at(-1)!.example.after },
    ];
    const log: string[] = [];
    const tx = {
      update: () => ({
        set: () => ({
          where: () => {
            log.push("update");
            return Promise.resolve();
          },
        }),
      }),
    };
    const db = {
      select: () => ({ from: () => Promise.resolve(rows) }),
      transaction: async (run: (t: typeof tx) => Promise<unknown>) => run(tx),
    };
    const { emitted, txs, emitHook } = spy();
    await runDefinitionUpgradeMigration({
      db: db as never,
      logger: { info: () => {} },
      emitHook,
    });
    expect(emitted).toEqual([
      {
        hook: coreHooks.resourceUpdated.id,
        payload: { resourceType: TYPE, ids: ["a"], changedFields: ["definition"] },
      },
    ]);
    // The row update and the event share the batch's transaction.
    expect(txs).toEqual([tx]);
    expect(log).toEqual(["update"]);
  });

  it("the boot definition upgrade writes in batches of 100, one event per batch", async () => {
    const before = DEFINITION_UPGRADES[0]!.example.before;
    const rows = Array.from({ length: 250 }, (_, i) => ({
      id: `r${i}`,
      name: `r${i}`,
      managedBy: null,
      definition: before,
    }));
    let transactions = 0;
    const tx = { update: () => ({ set: () => ({ where: () => Promise.resolve() }) }) };
    const db = {
      select: () => ({ from: () => Promise.resolve(rows) }),
      transaction: async (run: (t: typeof tx) => Promise<unknown>) => {
        transactions += 1;
        return run(tx);
      },
    };
    const { emitted, emitHook } = spy();
    await runDefinitionUpgradeMigration({
      db: db as never,
      logger: { info: () => {} },
      emitHook,
    });
    expect(transactions).toBe(3);
    expect(
      emitted.map((e) => (e.payload as { ids: string[] }).ids.length),
    ).toEqual([100, 100, 50]);
  });

  it("a failing event insert rolls the batch back (the migration rejects)", async () => {
    const before = DEFINITION_UPGRADES[0]!.example.before;
    const tx = { update: () => ({ set: () => ({ where: () => Promise.resolve() }) }) };
    let rolledBack = false;
    const db = {
      select: () => ({
        from: () => Promise.resolve([{ id: "a", name: "a", managedBy: null, definition: before }]),
      }),
      transaction: async (run: (t: typeof tx) => Promise<unknown>) => {
        try {
          return await run(tx);
        } catch (error) {
          rolledBack = true;
          throw error;
        }
      },
    };
    await expect(
      runDefinitionUpgradeMigration({
        db: db as never,
        logger: { info: () => {} },
        emitHook: (async () => {
          throw new Error("outbox down");
        }) as unknown as EmitHookFn,
      }),
    ).rejects.toThrow("outbox down");
    expect(rolledBack).toBe(true);
  });

  it("the webhook-subscription migration announces the created automations", async () => {
    const inserted: string[] = [];
    const tx = {
      // The failure an earlier attempt may have recorded.
      delete: () => ({ where: () => Promise.resolve() }),
      insert: () => ({
        values: () => ({
          // The record of the converted subscription.
          onConflictDoNothing: () => ({
            returning: async () => [{ subscriptionId: "sub-1" }],
          }),
          returning: () => {
            const id = `new-${inserted.length + 1}`;
            inserted.push(id);
            return Promise.resolve([{ id }]);
          },
        }),
      }),
    };
    const db = {
      select: () => ({ from: () => ({ where: () => ({ limit: () => Promise.resolve([]) }) }) }),
      transaction: async (run: (t: typeof tx) => Promise<unknown>) => run(tx),
    };
    const rpcClient = {
      forPlugin: () => ({
        listLegacySubscriptions: async () => [
          {
            id: "sub-1",
            name: "Hook",
            providerId: "integration-webhook.webhook",
            providerConfig: { url: "https://example.com/hook" },
            eventId: "incident.created",
            enabled: true,
          },
        ],
      }),
    };
    const { emitted, txs, emitHook } = spy();
    const logger = { info() {}, warn() {}, error() {}, debug() {} };
    const result = await runWebhookSubscriptionMigration({
      db: db as never,
      rpcClient: rpcClient as never,
      logger: logger as never,
      emitHook,
    });
    expect(result.migrated).toBe(1);
    expect(emitted).toEqual([
      { hook: coreHooks.resourceCreated.id, payload: { resourceType: TYPE, ids: ["new-1"] } },
    ]);
    expect(txs).toEqual([tx]);
  });
});
