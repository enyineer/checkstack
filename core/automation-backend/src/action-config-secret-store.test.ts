import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { secret, validateSecretIds } from "@checkstack/common";
import {
  AutomationDefinitionSchema,
  type Automation,
  type AutomationDefinition,
} from "@checkstack/automation-common";
import type { InternalSecretsService } from "@checkstack/secrets-backend";
import {
  backfillActionConfigSecrets,
  scheduleActionConfigSecretBackfill,
  createActionConfigSecrets,
  withActionConfigSecrets,
} from "./action-config-secret-store";
import { collectProviderActions } from "./action-config-secrets";
import type { AutomationStore } from "./automation-store";
import { literalSecretWarning, reconcileAutomation } from "./gitops-kinds";
import { createTestWrites } from "./automation-writes.test-fakes";

const hookSchema = z.object({
  url: z.string(),
  token: secret({ id: "token" }).optional(),
});
validateSecretIds({ schema: hookSchema, label: "test.hook" });

function createInternalStore(): InternalSecretsService & {
  values: Map<string, string>;
} {
  const values = new Map<string, string>();
  return {
    values,
    async set({ parts, value }) {
      values.set(parts.join(":"), value);
    },
    async get({ parts }) {
      return values.get(parts.join(":"));
    },
    async delete({ parts }) {
      values.delete(parts.join(":"));
    },
  };
}

function definition(token: string | undefined): AutomationDefinition {
  return AutomationDefinitionSchema.parse({
    name: "Hook",
    triggers: [{ event: "test.event" }],
    conditions: [],
    actions: [{ action: "test.hook", config: { url: "u", ...(token === undefined ? {} : { token }) } }],
  });
}

const tokenOf = (def: AutomationDefinition): unknown =>
  collectProviderActions(def.actions)[0]?.node.config.token;

/** Minimal in-memory store: only what the wrapper and these tests use. */
function createMemoryStore(): AutomationStore & { rows: Map<string, Automation> } {
  const rows = new Map<string, Automation>();
  const now = new Date();
  return {
    rows,
    async create(input, options) {
      const id = options?.id ?? "generated";
      const row: Automation = {
        id,
        name: input.name,
        status: input.status ?? "enabled",
        definition: AutomationDefinitionSchema.parse(input.definition),
        runAs: input.runAs ?? null,
        createdAt: now,
        updatedAt: now,
      };
      rows.set(id, row);
      return row;
    },
    async update(input) {
      const existing = rows.get(input.id);
      if (!existing) throw new Error("missing");
      const row = {
        ...existing,
        ...(input.definition ? { definition: AutomationDefinitionSchema.parse(input.definition) } : {}),
      };
      rows.set(input.id, row);
      return row;
    },
    async delete(id) {
      rows.delete(id);
    },
    async getById(id) {
      return rows.get(id);
    },
  } as AutomationStore & { rows: Map<string, Automation> };
}

function setup() {
  const internal = createInternalStore();
  const secrets = createActionConfigSecrets({
    getActionSchema: (id) => (id === "test.hook" ? hookSchema : undefined),
    getInternalSecrets: async () => internal,
  });
  const inner = createMemoryStore();
  const store = withActionConfigSecrets({ store: inner, secrets });
  return { internal, secrets, inner, store };
}

describe("withActionConfigSecrets", () => {
  it("create stores only a marker and keys the secret by the new row's id", async () => {
    const { internal, inner, store } = setup();
    const created = await store.create({
      name: "Hook",
      status: "enabled",
      definition: definition("inline-create"),
      runAs: "app-1",
    });
    const row = inner.rows.get(created.id);
    expect(JSON.stringify(row)).not.toContain("inline-create");
    expect([...internal.values.keys()][0]).toStartWith(`automation:${created.id}:`);
  });

  it("an update that does not touch the secret keeps it; delete removes it", async () => {
    const { internal, secrets, store } = setup();
    const created = await store.create({
      name: "Hook",
      status: "enabled",
      definition: definition("inline-keep"),
      runAs: "app-1",
    });
    // The editor reads the redacted automation and saves it back.
    const read = await secrets.redactAutomation(created);
    expect(JSON.stringify(read)).not.toContain("inline-keep");
    const updated = await store.update({ id: created.id, definition: read.definition });
    expect(tokenOf(updated.definition)).toBe(tokenOf(created.definition));
    // Blank also keeps.
    await store.update({ id: created.id, definition: definition("") });
    expect([...internal.values.values()]).toEqual(["inline-keep"]);

    await store.delete(created.id);
    expect(internal.values.size).toBe(0);
  });

  it("redacts a legacy literal on read without losing it on save", async () => {
    const { secrets } = setup();
    const automation = { id: "x", definition: definition("legacy-literal") };
    const read = await secrets.redactAutomation(automation);
    expect(tokenOf(read.definition)).toBe("");
  });
});

describe("backfillActionConfigSecrets", () => {
  function fakeDb(row: { id: string; definition: unknown }) {
    const writes: unknown[] = [];
    const db = {
      select: () => ({
        from: () => {
          const all = Promise.resolve([row]);
          return Object.assign(all, { where: () => Promise.resolve([row]) });
        },
      }),
      update: () => ({
        set: (values: { definition: unknown }) => ({
          where: async () => {
            writes.push(values.definition);
            row.definition = values.definition;
          },
        }),
      }),
    };
    return { db, writes };
  }
  const lock = {
    tryAcquire: async () => ({ release: async () => {} }),
  };
  const logger = { debug: () => {}, info: () => {}, warn: () => {} };

  it("moves an existing literal into the internal store, and is idempotent", async () => {
    const { internal, secrets } = setup();
    const row = { id: "legacy-1", definition: definition("pre-channel-literal") as unknown };
    const { db, writes } = fakeDb(row);

    const first = await backfillActionConfigSecrets({
      db: db as never,
      secrets,
      advisoryLock: lock as never,
      logger,
    });
    expect(first).toEqual({ migratedRows: 1, movedValues: 1 });
    expect(JSON.stringify(row.definition)).not.toContain("pre-channel-literal");
    expect([...internal.values.values()]).toEqual(["pre-channel-literal"]);

    const second = await backfillActionConfigSecrets({
      db: db as never,
      secrets,
      advisoryLock: lock as never,
      logger,
    });
    expect(second).toEqual({ migratedRows: 0, movedValues: 0 });
    expect(writes).toHaveLength(1);
  });

  it("leaves the literals alone right after a start", async () => {
    const { secrets } = setup();
    const { db, writes } = fakeDb({ id: "legacy-1", definition: definition("literal") });
    scheduleActionConfigSecretBackfill({
      db: db as never,
      secrets,
      advisoryLock: lock as never,
      logger: { ...logger, error: () => {} },
      delayMs: 50,
    });
    await Bun.sleep(5);
    expect(writes).toHaveLength(0);
    await Bun.sleep(150);
    expect(writes).toHaveLength(1);
  });

  it("asks for another attempt when an automation could not be rewritten", async () => {
    const { secrets } = setup();
    const { db } = fakeDb({ id: "legacy-1", definition: definition("pre-channel-literal") });
    const run = backfillActionConfigSecrets({
      db: { ...db, update: () => { throw new Error("connection timeout"); } } as never,
      secrets,
      advisoryLock: lock as never,
      logger,
    });
    await expect(run).rejects.toThrow("1 automation(s) are left");
  });

  it("skips when another pod holds the backfill lock", async () => {
    const { secrets } = setup();
    const { db, writes } = fakeDb({ id: "x", definition: definition("lit") });
    const result = await backfillActionConfigSecrets({
      db: db as never,
      secrets,
      advisoryLock: { tryAcquire: async () => null } as never,
      logger,
    });
    expect(result.migratedRows).toBe(0);
    expect(writes).toHaveLength(0);
  });
});

describe("GitOps literal secret warning", () => {
  it("findLiterals reports literal values only", async () => {
    const { secrets } = setup();
    expect(await secrets.findLiterals(definition("plain-token"))).toEqual([
      "actions[0].config.token",
    ]);
    expect(await secrets.findLiterals(definition("${{ secrets.HOOK }}"))).toEqual([]);
    expect(
      await secrets.findLiterals(definition("__autosecret__:t1:token")),
    ).toEqual([]);
    expect(await secrets.findLiterals(definition(""))).toEqual([]);
    expect(await secrets.findLiterals(definition(undefined))).toEqual([]);
  });

  it("reconcileAutomation warns on a literal and still applies it", async () => {
    const { secrets, internal, inner, store } = setup();
    const warnings: string[] = [];
    const result = await reconcileAutomation({
      writes: createTestWrites({ automationStore: store }),
      entity: {
        metadata: { name: "hook" },
        spec: definition("plain-token"),
      },
      logger: { info: () => {} },
      secrets,
      addWarning: (message) => warnings.push(message),
    });
    expect(warnings).toEqual([literalSecretWarning(["actions[0].config.token"])]);
    expect(warnings[0]).toContain("${{ secrets.<name> }}");
    // Applied: the literal moved into the internal store, the row has a marker.
    expect([...internal.values.values()]).toEqual(["plain-token"]);
    const stored = inner.rows.get(result.entityId);
    expect(stored).toBeDefined();
    expect(String(tokenOf(stored!.definition))).toStartWith("__autosecret__:");
  });

  it("reconcileAutomation does not warn for a secret reference", async () => {
    const { secrets, store } = setup();
    const warnings: string[] = [];
    await reconcileAutomation({
      writes: createTestWrites({ automationStore: store }),
      entity: { metadata: { name: "hook" }, spec: definition("${{ secrets.HOOK }}") },
      logger: { info: () => {} },
      secrets,
      addWarning: (message) => warnings.push(message),
    });
    expect(warnings).toEqual([]);
  });
});
