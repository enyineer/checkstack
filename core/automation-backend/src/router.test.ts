/**
 * Router behaviour tests.
 *
 * Each handler is exercised via oRPC's `call()` test helper so the
 * contract's middleware (auth, access checks, input coercion) runs the
 * same way it does in production.
 *
 * For DB-backed handlers (`listRuns`, `getRun`, `cancelRun`) we stub the
 * drizzle chain just enough to satisfy the call shape. The richer
 * round-trip behaviour is covered by integration tests against a real DB
 * via the dispatch engine tests.
 */
import { defineArtifactType } from "./action-types";
import { describe, it, expect, beforeEach, mock } from "bun:test";
import { z } from "zod";
import { call } from "@orpc/server";
import { AuthApi } from "@checkstack/auth-common";
import { resolveProcedureEmissions } from "@checkstack/backend-api";
import { defineHook, Versioned, type RpcClient, type RpcContext } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/backend-api/test-utils";
import {
  AUTOMATION_DEFINITION_CHANGED,
  automationContract,
  AUTOMATION_RUN_COMPLETED,
  type Automation,
  type AutomationDefinition,
  type CreateAutomationInput,
  type UpdateAutomationInput,
} from "@checkstack/automation-common";
import {
  createMockSignalService,
  type MockSignalService, mockClient } from "@checkstack/test-utils-backend";

import {
  createActionRegistry,
  type ActionRegistry,
} from "./action-registry";
import {
  createArtifactTypeRegistry,
  type ArtifactTypeRegistry,
} from "./artifact-type-registry";
import {
  createTriggerRegistry,
  type TriggerRegistry,
} from "./trigger-registry";
import { createAutomationTemplateRegistry } from "./template-registry";
import type {
  ActionDefinition,
  ArtifactTypeDefinition,
  TriggerDefinition,
} from "./action-types";
import type { AutomationStore } from "./automation-store";
import { createAutomationRouter, type AutomationRouter } from "./router";
import { makeDispatchDeps } from "./dispatch/test-fixtures";

// ─── Test plugin metadata ────────────────────────────────────────────────

const testPlugin = { pluginId: "test" } as const;

// ─── Sample fixtures ─────────────────────────────────────────────────────

const samplePayloadSchema = z.object({ incidentId: z.string() });
const sampleHook = defineHook({ id: "incident.created", payload: z.custom<{ incidentId: string }>() });

const sampleTrigger: TriggerDefinition<{ incidentId: string }> = {
  id: "incident.created",
  label: "Incident created",
  category: "Incidents",
  payloadSchema: samplePayloadSchema,
  hook: sampleHook,
  contextKey: (p) => p.incidentId,
  contextKeyLabel: "incident",
};

const sampleArtifactType = defineArtifactType({
  id: "thing",
  label: "Thing",
  description: "A test artifact",
  schema: z.object({ id: z.string() }),
});

const sampleAction: ActionDefinition<{ message: string }, { id: string }> = {
  id: "noop",
  label: "No-op",
  category: "Test",
  config: new Versioned({
    version: 1,
    schema: z.object({ message: z.string().max(1000).describe("Message") }),
  }),
  // The registry qualifies the artifact id to `test.thing`.
  produces: sampleArtifactType,
  execute: async () => ({ success: true, artifact: { id: "x" } }),
};


const sampleDefinition: AutomationDefinition = {
  name: "Sample",
  triggers: [{ id: "fire", event: "test.incident.created" }],
  conditions: [],
  actions: [],
  mode: "single",
  concurrency_scope: "automation",
  max_runs: 10,
};

// ─── In-memory automation store ──────────────────────────────────────────

function createInMemoryAutomationStore(): {
  store: AutomationStore;
  rows: Map<string, Automation>;
} {
  const rows = new Map<string, Automation>();
  let counter = 0;
  const now = () => new Date();

  const store: AutomationStore = {
    async create(input: CreateAutomationInput) {
      const id = `auto-${++counter}`;
      const automation: Automation = {
        id,
        name: input.name,
        description: input.description,
        group: input.group,
        status: input.status,
        definition: input.definition,
        runAs: input.runAs,
        createdAt: now(),
        updatedAt: now(),
      };
      rows.set(id, automation);
      return automation;
    },
    async update(input: UpdateAutomationInput) {
      const existing = rows.get(input.id);
      if (!existing) throw new Error(`Automation ${input.id} not found`);
      const next: Automation = {
        ...existing,
        name: input.name ?? existing.name,
        description: input.description ?? existing.description,
        // null clears, undefined leaves unchanged, string sets.
        group: input.group === undefined ? existing.group : (input.group ?? undefined),
        status: input.status ?? existing.status,
        definition: input.definition ?? existing.definition,
        runAs: input.runAs ?? existing.runAs,
        updatedAt: now(),
      };
      rows.set(input.id, next);
      return next;
    },
    async delete(id) {
      rows.delete(id);
    },
    async toggle(id, enabled) {
      const existing = rows.get(id);
      if (!existing) throw new Error(`Automation ${id} not found`);
      const next: Automation = {
        ...existing,
        status: enabled ? "enabled" : "disabled",
        updatedAt: now(),
      };
      rows.set(id, next);
      return next;
    },
    async getById(id) {
      return rows.get(id);
    },
    async list(filter) {
      const limit = filter?.limit ?? 50;
      const offset = filter?.offset ?? 0;
      const all = [...rows.values()].filter(
        (a) =>
          (!filter?.status || a.status === filter.status) &&
          (!filter?.group || a.group === filter.group) &&
          (!filter?.ids || filter.ids.includes(a.id)) &&
          (!filter?.query ||
            a.name.toLowerCase().includes(filter.query.toLowerCase()) ||
            (a.description ?? "")
              .toLowerCase()
              .includes(filter.query.toLowerCase())),
      );
      return {
        items: all.slice(offset, offset + limit),
        total: all.length,
      };
    },
    async listGroups() {
      const groups = new Set<string>();
      for (const a of rows.values()) if (a.group) groups.add(a.group);
      return [...groups].sort();
    },
    async findEnabledByTriggerEvent() {
      return [];
    },
    async listEnabled() {
      return [];
    },
  };

  return { store, rows };
}

// ─── Fluent drizzle-chain mock helpers ───────────────────────────────────

/**
 * Build a fluent stub for a `db.select().from(...).where(...).orderBy().limit().offset()`
 * chain. The terminal call resolves to `rows`. Suitable for both the
 * `await` form and the `.limit/.orderBy/...` chained form.
 */
interface FluentSelectTail extends Promise<unknown[]> {
  where: ReturnType<typeof mock>;
  orderBy: ReturnType<typeof mock>;
  limit: ReturnType<typeof mock>;
  offset: ReturnType<typeof mock>;
}

function fluentSelect(rows: unknown[]) {
  const terminal = Promise.resolve(rows);
  const tail: FluentSelectTail = Object.assign(terminal, {
    where: mock(() => tail),
    orderBy: mock(() => tail),
    limit: mock(() => tail),
    offset: mock(() => tail),
  });
  return {
    from: mock(() => tail),
  };
}

function fluentInsertReturning(row: unknown) {
  return {
    values: mock(() => ({
      returning: mock(() => Promise.resolve([row])),
    })),
  };
}

function fluentUpdate() {
  return {
    set: mock(() => ({
      where: mock(() => Promise.resolve()),
    })),
  };
}

function fluentDelete() {
  return {
    where: mock(() => Promise.resolve()),
  };
}

// ─── Shared per-test deps ─────────────────────────────────────────────────

interface RouterHarness {
  router: AutomationRouter;
  context: RpcContext;
  automationStore: AutomationStore;
  triggerRegistry: TriggerRegistry;
  actionRegistry: ActionRegistry;
  artifactTypeRegistry: ArtifactTypeRegistry;
  signalService: MockSignalService;
  automationRows: Map<string, Automation>;
  db: ReturnType<typeof createMockDbForRouter>;
  dispatchDeps: ReturnType<typeof makeDispatchDeps>["deps"];
}

function createMockDbForRouter() {
  const ops = {
    select: mock(() => fluentSelect([])),
    // `listAutomations` loads each listed automation's latest run.
    selectDistinctOn: mock(() => fluentSelect([])),
    // `listAutomations` with a `systemId` reads the distinct automation ids
    // of the system's runs.
    selectDistinct: mock(() => fluentSelect([])),
    insert: mock(() => fluentInsertReturning(undefined)),
    update: mock(() => fluentUpdate()),
    delete: mock(() => fluentDelete()),
  };
  return {
    ...ops,
    // A transaction handle exposes the same query surface as `db`, so handlers
    // that wrap multi-statement writes in `db.transaction` (e.g. cancelRun, which
    // now commits the run status + wait-lock/state teardown atomically) work the
    // same against this mock.
    transaction: mock(<T>(fn: (tx: typeof ops) => Promise<T>): Promise<T> =>
      fn(ops),
    ),
  };
}

function makeRouter({
  appAccessRules = [],
}: {
  /** Access rules every bindable service account holds. */
  appAccessRules?: string[];
} = {}): RouterHarness {
  const { store: automationStore, rows: automationRows } =
    createInMemoryAutomationStore();

  const triggerRegistry = createTriggerRegistry();
  triggerRegistry.register(sampleTrigger, testPlugin);

  const actionRegistry = createActionRegistry();
  actionRegistry.register(sampleAction, testPlugin);

  const artifactTypeRegistry = createArtifactTypeRegistry();
  artifactTypeRegistry.register(sampleArtifactType, testPlugin);

  const signalService = createMockSignalService();
  const db = createMockDbForRouter();

  const { deps: dispatchDeps } = makeDispatchDeps({
    actions: actionRegistry,
    artifactTypes: artifactTypeRegistry,
    triggers: triggerRegistry,
  });

  const router = createAutomationRouter({
    db: db as never,
    automationStore,
    triggerRegistry,
    actionRegistry,
    artifactTypeRegistry,
    templateRegistry: createAutomationTemplateRegistry(),
    dispatchDeps,
    signalService,
    logger: dispatchDeps.logger,
    // Trusted client used only by the bind-authority check: returns a
    // service account whose access rules are a subset of the caller's (the
    // mock RPC context has no access rules), so binding `runAs` is allowed.
    authClient: mockClient(AuthApi, {
      enrichApplicationPrincipal: async ({ applicationId }) => ({
        id: applicationId,
        name: applicationId,
        roles: [],
        teamIds: [],
        accessRules: appAccessRules,
      }),
    }),
  });

  const context = createMockRpcContext();

  return {
    router,
    context,
    automationStore,
    triggerRegistry,
    actionRegistry,
    artifactTypeRegistry,
    signalService,
    automationRows,
    db,
    dispatchDeps,
  };
}

// ─── Tests ───────────────────────────────────────────────────────────────

describe("Automation Router", () => {
  let h: RouterHarness;
  beforeEach(() => {
    h = makeRouter();
  });

  // ─── CRUD ──────────────────────────────────────────────────────────────

  describe("listAutomations", () => {
    it("paginates the in-memory store and returns total", async () => {
      await h.automationStore.create({
        name: "A",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      await h.automationStore.create({
        name: "B",
        status: "disabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      const res = await call(
        h.router.listAutomations,
        { limit: 50, offset: 0 },
        { context: h.context },
      );
      expect(res.total).toBe(2);
      expect(res.items).toHaveLength(2);
    });

    it("filters by a case-insensitive query on name", async () => {
      await h.automationStore.create({
        name: "Page on-call",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      await h.automationStore.create({
        name: "Nightly cleanup",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      const res = await call(
        h.router.listAutomations,
        { limit: 50, offset: 0, query: "ON-CALL" },
        { context: h.context },
      );
      expect(res.total).toBe(1);
      expect(res.items[0]?.name).toBe("Page on-call");
    });

    it("narrows to the automations that ran for the system", async () => {
      const ran = await h.automationStore.create({
        name: "Ran for the system",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      await h.automationStore.create({
        name: "Never ran for it",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      h.db.selectDistinct.mockReturnValueOnce(fluentSelect([{ id: ran.id }]));
      const res = await call(
        h.router.listAutomations,
        { limit: 50, offset: 0, systemId: "system-1" },
        { context: h.context },
      );
      expect(res.total).toBe(1);
      expect(res.items[0]?.name).toBe("Ran for the system");
    });

    it("returns nothing for a system no automation ran for", async () => {
      await h.automationStore.create({
        name: "A",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      const res = await call(
        h.router.listAutomations,
        { limit: 50, offset: 0, systemId: "system-1" },
        { context: h.context },
      );
      expect(res.total).toBe(0);
      expect(res.items).toHaveLength(0);
    });

    it("attaches each automation's most recent run (one batched query)", async () => {
      const created = await h.automationStore.create({
        name: "A",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      await h.automationStore.create({
        name: "Never ran",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      const startedAt = new Date("2026-12-01T10:00:00.000Z");
      h.db.selectDistinctOn.mockReturnValueOnce(
        fluentSelect([
          { automationId: created.id, status: "failed", startedAt, errorMessage: "boom" },
        ]) as never,
      );
      const res = await call(
        h.router.listAutomations,
        { limit: 50, offset: 0 },
        { context: h.context },
      );
      const byName = new Map(res.items.map((item) => [item.name, item]));
      expect(byName.get("A")?.lastRun).toEqual({ status: "failed", startedAt, errorMessage: "boom" });
      expect(byName.get("Never ran")?.lastRun).toBeUndefined();
      expect(h.db.selectDistinctOn).toHaveBeenCalledTimes(1);
    });

    it("filters by status", async () => {
      await h.automationStore.create({
        name: "A",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      await h.automationStore.create({
        name: "B",
        status: "disabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      const res = await call(
        h.router.listAutomations,
        { limit: 50, offset: 0, status: "enabled" },
        { context: h.context },
      );
      expect(res.total).toBe(1);
      expect(res.items[0]?.name).toBe("A");
    });

    it("threads the group filter through to the store", async () => {
      await h.automationStore.create({
        name: "A",
        group: "Alerting",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      await h.automationStore.create({
        name: "B",
        group: "Networking",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      const res = await call(
        h.router.listAutomations,
        { limit: 50, offset: 0, group: "Alerting" },
        { context: h.context },
      );
      expect(res.total).toBe(1);
      expect(res.items[0]?.name).toBe("A");
    });
  });

  describe("listAutomationGroups", () => {
    it("returns the distinct non-null group values", async () => {
      await h.automationStore.create({
        name: "A",
        group: "Networking",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      await h.automationStore.create({
        name: "B",
        group: "Alerting",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      await h.automationStore.create({
        name: "C",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      const res = await call(
        h.router.listAutomationGroups,
        {},
        { context: h.context },
      );
      expect(res.groups).toEqual(["Alerting", "Networking"]);
    });
  });

  describe("getAutomation", () => {
    it("returns the row by id", async () => {
      const created = await h.automationStore.create({
        name: "A",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      const res = await call(
        h.router.getAutomation,
        { id: created.id },
        { context: h.context },
      );
      expect(res.id).toBe(created.id);
    });

    it("404s on unknown id", async () => {
      await expect(
        call(
          h.router.getAutomation,
          { id: "missing" },
          { context: h.context },
        ),
      ).rejects.toThrow(/not found/i);
    });
  });

  describe("createAutomation", () => {
    it("persists the automation", async () => {
      const res = await call(
        h.router.createAutomation,
        {
          name: "New",
          status: "enabled",
          definition: sampleDefinition,
          runAs: "app-test",
        },
        { context: h.context },
      );
      expect(res.name).toBe("New");
    });
  });

  describe("updateAutomation", () => {
    it("updates the automation", async () => {
      const created = await h.automationStore.create({
        name: "Old",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      const res = await call(
        h.router.updateAutomation,
        { id: created.id, name: "New" },
        { context: h.context },
      );
      expect(res.name).toBe("New");
    });

    it("404s when the automation does not exist", async () => {
      await expect(
        call(
          h.router.updateAutomation,
          { id: "missing", name: "Whatever" },
          { context: h.context },
        ),
      ).rejects.toThrow(/not found/i);
    });
  });

  describe("deleteAutomation", () => {
    it("removes the row", async () => {
      const created = await h.automationStore.create({
        name: "Doomed",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      const res = await call(
        h.router.deleteAutomation,
        { id: created.id },
        { context: h.context },
      );
      expect(res.success).toBe(true);
      expect(await h.automationStore.getById(created.id)).toBeUndefined();
    });

    it("404s when missing", async () => {
      await expect(
        call(
          h.router.deleteAutomation,
          { id: "missing" },
          { context: h.context },
        ),
      ).rejects.toThrow(/not found/i);
    });
  });

  describe("toggleAutomation", () => {
    it("disables an enabled row", async () => {
      const created = await h.automationStore.create({
        name: "X",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      const res = await call(
        h.router.toggleAutomation,
        { id: created.id, enabled: false },
        { context: h.context },
      );
      expect(res.status).toBe("disabled");
    });
  });

  // ─── Definition validation ───────────────────────────────────────────

  describe("validateDefinition", () => {
    it("returns valid: true for a well-formed definition", async () => {
      const res = await call(
        h.router.validateDefinition,
        { definition: sampleDefinition },
        { context: h.context },
      );
      expect(res.valid).toBe(true);
      expect(res.errors).toEqual([]);
    });

    it("returns issues for an invalid definition", async () => {
      const res = await call(
        h.router.validateDefinition,
        { definition: { name: "", triggers: [] } },
        { context: h.context },
      );
      expect(res.valid).toBe(false);
      expect(res.errors.length).toBeGreaterThan(0);
      // every error should carry path + message
      for (const err of res.errors) {
        expect(typeof err.message).toBe("string");
        expect(Array.isArray(err.path)).toBe(true);
      }
    });
  });

  // ─── Registry introspection ─────────────────────────────────────────

  describe("listTriggers", () => {
    it("returns the registered triggers with payload schemas", async () => {
      const res = await call(
        h.router.listTriggers,
        {},
        { context: h.context },
      );
      expect(res.items).toHaveLength(1);
      expect(res.items[0]?.qualifiedId).toBe("test.incident.created");
      expect(res.items[0]?.payloadSchema).toBeDefined();
      // contextKeyLabel flows through to the wire format for the editor's
      // window "Partition by" default hint.
      expect(res.items[0]?.contextKeyLabel).toBe("incident");
    });
  });

  describe("listActions", () => {
    it("returns the registered actions with `produces` propagated", async () => {
      const res = await call(
        h.router.listActions,
        {},
        { context: h.context },
      );
      expect(res.items).toHaveLength(1);
      expect(res.items[0]?.produces).toBe("test.thing");
      expect(res.items[0]?.consumes).toEqual([]);
    });
  });

  describe("listArtifactTypes", () => {
    it("returns the registered artifact types", async () => {
      const res = await call(
        h.router.listArtifactTypes,
        {},
        { context: h.context },
      );
      expect(res.items).toHaveLength(1);
      expect(res.items[0]?.qualifiedId).toBe("test.thing");
    });
  });

  // ─── manualRun ───────────────────────────────────────────────────────

  describe("manualRun", () => {
    it("404s on missing automation", async () => {
      await expect(
        call(
          h.router.manualRun,
          { automationId: "missing", payload: {} },
          { context: h.context },
        ),
      ).rejects.toThrow(/not found/i);
    });

    it("400s when no trigger matches", async () => {
      const created = await h.automationStore.create({
        name: "X",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      await expect(
        call(
          h.router.manualRun,
          {
            automationId: created.id,
            triggerId: "does-not-exist",
            payload: {},
          },
          { context: h.context },
        ),
      ).rejects.toThrow(/Trigger does-not-exist not found/);
    });

    it("dispatches with the first trigger when none specified", async () => {
      const created = await h.automationStore.create({
        name: "X",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      const res = await call(
        h.router.manualRun,
        {
          automationId: created.id,
          payload: { incidentId: "INC-1" },
        },
        { context: h.context },
      );
      expect(res.runId).toMatch(/^run-/);
      // run-completed signal fires once the dispatch returns
      expect(
        h.signalService.wasSignalEmitted(AUTOMATION_RUN_COMPLETED.id),
      ).toBe(true);
    });
  });

  describe("manualRun access level (operate)", () => {
    // No team grants: an instance is reachable only through the caller's
    // global rules (the real auth service answers `hasGlobalAccess` back for an
    // object that is not team-private).
    const asUser = (accessRules: string[]) =>
      createMockRpcContext({
        user: { type: "user", id: "u-1", accessRules },
        pluginMetadata: { pluginId: "automation" },
        auth: {
          check: async ({ hasGlobalAccess }: { hasGlobalAccess: boolean }) => ({
            hasAccess: hasGlobalAccess,
          }),
          listAccessibleObjectIds: async () => [],
          hasAnyTypeGrant: async () => ({ hasGrant: false }),
        } as unknown as RpcContext["auth"],
      });

    async function seedAutomation() {
      return h.automationStore.create({
        name: "X",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
    }

    it("lets an operator run an automation without being able to edit it", async () => {
      const created = await seedAutomation();
      const operator = asUser(["automation.automation.operate"]);
      const res = await call(
        h.router.manualRun,
        { automationId: created.id, payload: {} },
        { context: operator },
      );
      expect(res.runId).toMatch(/^run-/);
      await expect(
        call(
          h.router.updateAutomation,
          { id: created.id, name: "Renamed" },
          { context: operator },
        ),
      ).rejects.toThrow(/FORBIDDEN|Missing access|Access denied/i);
    });

    it("denies a viewer who only holds read", async () => {
      const created = await seedAutomation();
      await expect(
        call(
          h.router.manualRun,
          { automationId: created.id, payload: {} },
          { context: asUser(["automation.automation.read"]) },
        ),
      ).rejects.toThrow(/FORBIDDEN|Missing access|Access denied/i);
    });

    it("still lets a manager run (manage implies operate)", async () => {
      const created = await seedAutomation();
      const res = await call(
        h.router.manualRun,
        { automationId: created.id, payload: {} },
        { context: asUser(["automation.automation.manage"]) },
      );
      expect(res.runId).toMatch(/^run-/);
    });
  });

  // ─── cancelRun ───────────────────────────────────────────────────────

  describe("cancelRun", () => {
    it("404s when the run does not exist", async () => {
      h.db.select.mockReturnValueOnce(fluentSelect([]) as never);
      await expect(
        call(
          h.router.cancelRun,
          { id: "missing", automationId: "a1" },
          { context: h.context },
        ),
      ).rejects.toThrow(/not found/i);
    });

    it("is idempotent for runs already in a terminal state", async () => {
      h.db.select.mockReturnValueOnce(
        fluentSelect([
          {
            id: "r1",
            automationId: "a1",
            triggerId: "t",
            triggerEventId: "e",
            triggerPayload: {},
            contextKey: null,
            status: "success",
            errorMessage: null,
            startedAt: new Date(),
            finishedAt: new Date(),
          },
        ]) as never,
      );
      const res = await call(
        h.router.cancelRun,
        { id: "r1", automationId: "a1" },
        { context: h.context },
      );
      expect(res.success).toBe(true);
      // no update / delete because already terminal
      expect(h.db.update).not.toHaveBeenCalled();
      expect(h.db.delete).not.toHaveBeenCalled();
    });

    it("cancels a running run, tears down wait locks + state, and broadcasts", async () => {
      h.db.select.mockReturnValueOnce(
        fluentSelect([
          {
            id: "r1",
            automationId: "a1",
            triggerId: "t",
            triggerEventId: "e",
            triggerPayload: {},
            contextKey: null,
            status: "running",
            errorMessage: null,
            startedAt: new Date(),
            finishedAt: null,
          },
        ]) as never,
      );
      const res = await call(
        h.router.cancelRun,
        { id: "r1", automationId: "a1" },
        { context: h.context },
      );
      expect(res.success).toBe(true);
      expect(h.db.update).toHaveBeenCalled();
      expect(h.db.delete).toHaveBeenCalledTimes(2); // wait locks + run state
      expect(
        h.signalService
          .getRecordedSignalsById(AUTOMATION_RUN_COMPLETED.id)[0]
          ?.payload,
      ).toMatchObject({ runId: "r1", status: "cancelled" });
    });
  });

  // ─── renderTemplate ──────────────────────────────────────────────────

  describe("renderTemplate", () => {
    it("renders a template with the provided context", async () => {
      const res = await call(
        h.router.renderTemplate,
        {
          template: "Hello {{ name }}!",
          context: { name: "world" },
          mode: "template",
        },
        { context: h.context },
      );
      expect(res.success).toBe(true);
      expect(res.output).toBe("Hello world!");
    });

    it("evaluates a condition", async () => {
      const res = await call(
        h.router.renderTemplate,
        {
          template: "x > 0",
          context: { x: 5 },
          mode: "condition",
        },
        { context: h.context },
      );
      expect(res.success).toBe(true);
      expect(res.booleanResult).toBe(true);
    });

    it("returns parse errors with line / column", async () => {
      const res = await call(
        h.router.renderTemplate,
        {
          template: "Hello {{ name",
          context: {},
          mode: "template",
        },
        { context: h.context },
      );
      expect(res.success).toBe(false);
      expect(res.error?.message).toBeDefined();
      expect(typeof res.error?.line).toBe("number");
      expect(typeof res.error?.column).toBe("number");
    });
  });

  describe("testScript", () => {
    it("runs a shell script against the flattened sample context", async () => {
      const res = await call(
        h.router.testScript,
        {
          kind: "shell",
          script: 'echo "$CHECKSTACK_TRIGGER_PAYLOAD_ID"',
          context: { trigger: { event: "incident.created", payload: { id: "INC-7" } } },
          timeoutMs: 10_000,
        },
        { context: h.context },
      );
      expect(res.exitCode).toBe(0);
      expect(res.stdout).toBe("INC-7");
      expect(res.error).toBeUndefined();
      expect(res.timedOut).toBe(false);
    });

    it("surfaces a non-zero shell exit code as an error", async () => {
      const res = await call(
        h.router.testScript,
        { kind: "shell", script: "exit 3", timeoutMs: 10_000 },
        { context: h.context },
      );
      expect(res.exitCode).toBe(3);
      expect(res.error).toContain("exited with code 3");
    });

    it("runs a typescript script and returns its default export", async () => {
      const res = await call(
        h.router.testScript,
        {
          kind: "typescript",
          script: "export default { ok: context.trigger.payload.id };",
          context: { trigger: { event: "e", payload: { id: "INC-9" } } },
          timeoutMs: 10_000,
        },
        { context: h.context },
      );
      expect(res.result).toEqual({ ok: "INC-9" });
      expect(res.error).toBeUndefined();
    });
  });

  describe("getRunScopeForReplay", () => {
    it("reconstructs trigger + artifacts and reports snapshot availability", async () => {
      // First select() → the run row; second select() → artifact rows.
      const runRow = {
        id: "run-1",
        triggerEventId: "incident.incident.created",
        triggerPayload: { id: "INC-7" },
      };
      const artifactRows = [
        { artifactType: "jira.issue", actionId: "j", data: { key: "P-1" } },
      ];
      h.db.select = mock(() => fluentSelect([runRow]))
        .mockImplementationOnce(() => fluentSelect([runRow]))
        .mockImplementationOnce(() => fluentSelect(artifactRows));
      h.dispatchDeps.runStateStore.load = mock(async () => ({
        scopeSnapshot: { vars: { count: 2 } },
        lastActionPath: null,
        lastHeartbeatAt: new Date(),
      }));

      const res = await call(
        h.router.getRunScopeForReplay,
        { runId: "run-1", automationId: "a1" },
        { context: h.context },
      );

      expect(res.context.trigger).toEqual({
        event: "incident.incident.created",
        payload: { id: "INC-7" },
      });
      expect(res.context.artifacts).toEqual({
        "jira.issue": { key: "P-1" },
        j: { key: "P-1" },
      });
      expect(res.context.var).toEqual({ count: 2 });
      expect(res.scopeSnapshotAvailable).toBe(true);
    });

    it("reports scopeSnapshotAvailable=false when the run state is cleared", async () => {
      const runRow = {
        id: "run-2",
        triggerEventId: "e",
        triggerPayload: {},
      };
      h.db.select = mock(() => fluentSelect([runRow]))
        .mockImplementationOnce(() => fluentSelect([runRow]))
        .mockImplementationOnce(() => fluentSelect([]));
      h.dispatchDeps.runStateStore.load = mock(async () => undefined);

      const res = await call(
        h.router.getRunScopeForReplay,
        { runId: "run-2", automationId: "a1" },
        { context: h.context },
      );
      expect(res.scopeSnapshotAvailable).toBe(false);
      expect(res.context.var).toEqual({});
    });

    it("404s on an unknown run id", async () => {
      h.db.select = mock(() => fluentSelect([]));
      await expect(
        call(
          h.router.getRunScopeForReplay,
          { runId: "missing", automationId: "a1" },
          { context: h.context },
        ),
      ).rejects.toThrow(/not found/i);
    });
  });
});

// ─── Handler-enforced write authorization (write-access.ts) ──────────────

describe("updateAutomation runAs re-check (confused deputy)", () => {
  const PRIVILEGED_RULE = "incident.incident.manage";
  const teamManager = createMockRpcContext({
    user: {
      type: "user",
      id: "team-manager",
      accessRules: ["automation.automation.manage"],
    },
  });

  async function seed(h: RouterHarness) {
    return h.automationStore.create({
      name: "Privileged",
      status: "enabled",
      definition: sampleDefinition,
      runAs: "app-privileged",
    });
  }

  it("rejects a definition change by a caller who cannot bind the EXISTING runAs", async () => {
    const h = makeRouter({ appAccessRules: [PRIVILEGED_RULE] });
    const created = await seed(h);
    await expect(
      call(
        h.router.updateAutomation,
        {
          id: created.id,
          definition: { ...sampleDefinition, max_runs: 20 },
        },
        { context: teamManager },
      ),
    ).rejects.toThrow(/not allowed to run an automation as/);
  });

  it("still allows a name-only edit by that caller", async () => {
    const h = makeRouter({ appAccessRules: [PRIVILEGED_RULE] });
    const created = await seed(h);
    const res = await call(
      h.router.updateAutomation,
      { id: created.id, name: "Renamed" },
      { context: teamManager },
    );
    expect(res.name).toBe("Renamed");
  });

  it("still allows re-saving an UNCHANGED definition", async () => {
    const h = makeRouter({ appAccessRules: [PRIVILEGED_RULE] });
    const created = await seed(h);
    const res = await call(
      h.router.updateAutomation,
      { id: created.id, definition: sampleDefinition },
      { context: teamManager },
    );
    expect(res.id).toBe(created.id);
  });

  it("allows a definition change by a caller who could bind the runAs", async () => {
    const h = makeRouter({ appAccessRules: [PRIVILEGED_RULE] });
    const created = await seed(h);
    const res = await call(
      h.router.updateAutomation,
      { id: created.id, definition: { ...sampleDefinition, max_runs: 20 } },
      {
        context: createMockRpcContext({
          user: {
            type: "user",
            id: "privileged",
            accessRules: ["automation.automation.manage", PRIVILEGED_RULE],
          },
        }),
      },
    );
    expect(res.definition.max_runs).toBe(20);
  });
});

describe("automation secret references", () => {
  const withSecretRef = (name: string): AutomationDefinition => ({
    ...sampleDefinition,
    actions: [
      {
        id: "a1",
        action: "test.noop",
        enabled: true,
        continue_on_error: false,
        config: { message: `\${{ secrets.${name} }}` },
      },
    ],
  });
  const teamManager = createMockRpcContext({
    user: { type: "user", id: "team-manager", accessRules: [] },
  });

  it("rejects a team-scoped manager adding a secret reference", async () => {
    const h = makeRouter();
    const created = await h.automationStore.create({
      name: "A",
      status: "enabled",
      definition: sampleDefinition,
      runAs: "app-test",
    });
    await expect(
      call(
        h.router.updateAutomation,
        { id: created.id, definition: withSecretRef("PROD_TOKEN") },
        { context: teamManager },
      ),
    ).rejects.toThrow(/PROD_TOKEN/);
  });

  it("rejects it on create too", async () => {
    const h = makeRouter();
    await expect(
      call(
        h.router.createAutomation,
        {
          name: "A",
          status: "enabled",
          definition: withSecretRef("PROD_TOKEN"),
          runAs: "app-test",
        },
        { context: teamManager },
      ),
    ).rejects.toThrow(/PROD_TOKEN/);
  });

  it("allows the global automation manager and keeps unchanged references", async () => {
    const h = makeRouter();
    const created = await call(
      h.router.createAutomation,
      {
        name: "A",
        status: "enabled",
        definition: withSecretRef("PROD_TOKEN"),
        runAs: "app-test",
      },
      { context: h.context },
    );
    const res = await call(
      h.router.updateAutomation,
      { id: created.id, name: "Renamed", definition: withSecretRef("PROD_TOKEN") },
      { context: teamManager },
    );
    expect(res.name).toBe("Renamed");
  });
});

describe("automation mutations declare their signal via meta.emits", () => {
  const payloadOf = ({
    procedure,
    input,
    output,
  }: {
    procedure:
      | "createAutomation"
      | "updateAutomation"
      | "deleteAutomation"
      | "toggleAutomation";
    input: unknown;
    output: unknown;
  }) => {
    const { emits } = automationContract[procedure]["~orpc"].meta as {
      emits: Parameters<typeof resolveProcedureEmissions>[0]["emits"];
    };
    const { emissions, problems } = resolveProcedureEmissions({
      emits,
      input,
      output,
    });
    expect(problems).toEqual([]);
    expect(emissions.map((e) => e.signal)).toEqual([
      AUTOMATION_DEFINITION_CHANGED,
    ]);
    return emissions[0]?.payload;
  };

  it("create and update announce the stored automation's id", () => {
    expect(
      payloadOf({ procedure: "createAutomation", input: {}, output: { id: "a1" } }),
    ).toEqual({ action: "created", automationId: "a1" });
    expect(
      payloadOf({ procedure: "updateAutomation", input: {}, output: { id: "a1" } }),
    ).toEqual({ action: "updated", automationId: "a1" });
  });

  it("delete announces deleted and toggle announces updated, by input id", () => {
    expect(
      payloadOf({ procedure: "deleteAutomation", input: { id: "a2" }, output: {} }),
    ).toEqual({ action: "deleted", automationId: "a2" });
    expect(
      payloadOf({ procedure: "toggleAutomation", input: { id: "a2" }, output: {} }),
    ).toEqual({ action: "updated", automationId: "a2" });
  });
});
