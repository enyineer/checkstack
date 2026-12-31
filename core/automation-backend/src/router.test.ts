import { permissiveRegistries } from "./automation-writes.test-fakes";
/**
 * Router behavior tests.
 *
 * Each handler is exercised via oRPC's `call()` test helper so the
 * contract's middleware (auth, access checks, input coercion) runs the
 * same way it does in production.
 *
 * For DB-backed handlers (`listRuns`, `getRun`, `cancelRun`) we stub the
 * drizzle chain just enough to satisfy the call shape. The richer
 * round-trip behavior is covered by integration tests against a real DB
 * via the dispatch engine tests.
 */
import { defineArtifactType } from "@checkstack/automation-backend-api";
import { describe, it, expect, beforeEach, mock } from "bun:test";
import { z } from "zod";
import { call } from "@orpc/server";
import { AuthApi } from "@checkstack/auth-common";
import { resolveProcedureEmissions } from "@checkstack/backend-api";
import { type RpcClient, type RpcContext } from "@checkstack/backend-api";
import { createMockRpcContext, createMockSignalService, type MockSignalService, mockClient, useTestScriptSandbox } from "@checkstack/test-utils-backend";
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
  entityKind,
  testPluginMetadata,
  configString,
  defineAccessRule,
  defineHook,
  secret,
  Versioned,
} from "@checkstack/common";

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
import type { ActionDefinition, ArtifactTypeDefinition, TriggerDefinition } from "@checkstack/automation-backend-api";
import type { AutomationStore } from "./automation-store";
import { createAutomationRouter, type AutomationRouter } from "./router";
import { createAutomationWrites } from "./automation-writes";
import { makeDispatchDeps } from "./dispatch/test-fixtures";
import { compileOutcomes } from "./outcomes/outcome-compiler";
import { createChangeDeriverRegistry } from "./entity/change-derivers";
import { createOutcomeRegistry, type OutcomeRegistry } from "./outcomes/outcome-registry";
import { fakeReader, lookupOf, sampleCatalog } from "./outcomes/fake-target-providers";
import type { TargetProviderLookup } from "./outcomes/target-resolver";
import { fakeRunAsAccess } from "@checkstack/automation-backend-api/testing";
import { defineAction, defineTrigger } from "@checkstack/automation-backend-api";

useTestScriptSandbox();

// ─── Test plugin metadata ────────────────────────────────────────────────

const testPlugin = testPluginMetadata({ pluginId: "test" });

// ─── Sample fixtures ─────────────────────────────────────────────────────

const samplePayloadSchema = z.object({ incidentId: z.string() });
const sampleHook = defineHook({ plugin: { pluginId: "incident" }, id: "created", payload: z.custom<{ incidentId: string }>() });

const sampleTrigger = defineTrigger({
  id: "incident.created",
  label: "Incident created",
  category: "Incidents",
  payloadSchema: samplePayloadSchema,
  hook: sampleHook,
  contextKey: ({ payload: p }) => p.incidentId,
  contextKeyLabel: "incident",
});

const sampleArtifactType = defineArtifactType({
  id: "thing",
  label: "Thing",
  description: "A test artifact",
  schema: z.object({ id: z.string() }),
});

const sampleAction = defineAction({
  id: "noop",
  label: "No-op",
  category: "Test",
  config: new Versioned({
    version: 1,
    schema: z.object({ message: z.string().max(1000).describe("Message") }),
  }),
  // The registry qualifies the artifact id to `test.thing`.
  produces: sampleArtifactType,
  execute: async () => ({ ok: true, artifact: { id: "x" } }),
});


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
  appTeamIds = [],
  targets,
  attention,
}: {
  /** The shared problem store's open "needs attention" problems (none by default). */
  attention?: { findActiveMany: (keys: Array<{ automationId: string }>) => Promise<Map<string, { summary: string | null }>> };
  /** Access rules every bindable service account holds. */
  appAccessRules?: string[];
  appTeamIds?: string[];
  /**
   * Outcome + target registries (outcomes are compiled into the trigger
   * registry), as `index.ts` wires them.
   */
  targets?: {
    outcomeRegistry: OutcomeRegistry;
    targetRegistry: TargetProviderLookup & {
      hasProviders(): boolean;
      getProviders(): unknown[];
    };
  };
} = {}): RouterHarness {
  const { store: automationStore, rows: automationRows } =
    createInMemoryAutomationStore();

  const triggerRegistry = createTriggerRegistry();
  triggerRegistry.register(sampleTrigger, testPlugin);
  if (targets) {
    compileOutcomes({
      outcomes: targets.outcomeRegistry.getOutcomes(),
      triggerRegistry,
      changeDerivers: createChangeDeriverRegistry(),
      logger: { debug() {}, info() {}, warn() {}, error() {} } as never,
    });
  }

  const actionRegistry = createActionRegistry();
  actionRegistry.register(sampleAction, testPlugin);

  const artifactTypeRegistry = createArtifactTypeRegistry();
  artifactTypeRegistry.register(sampleArtifactType, testPlugin);

  const signalService = createMockSignalService();
  const db = createMockDbForRouter();

  // One validated template, served under a new id with its former id kept.
  const templateRegistry = createAutomationTemplateRegistry();
  templateRegistry.register(
    {
      id: "sample-template",
      legacyIds: ["automation.sample-template"],
      label: "Sample template",
      description: "A template",
      category: "Test",
      definition: sampleDefinition,
    },
    testPlugin,
  );
  templateRegistry.setValidator(async ({ templates }) => templates);

  const { deps: dispatchDeps } = makeDispatchDeps({
    actions: actionRegistry,
    artifactTypes: artifactTypeRegistry,
    triggers: triggerRegistry,
  });

  // Trusted client used by the run-as existence and bind-authority checks:
  // returns a service account whose access rules are a subset of the caller's
  // (the mock RPC context has no access rules), so binding `runAs` is allowed.
  const authClient = mockClient(AuthApi, {
    enrichApplicationPrincipal: async ({ applicationId }) => ({
      id: applicationId,
      name: applicationId,
      roles: [],
      teamIds: appTeamIds,
      accessRules: appAccessRules,
    }),
  });
  const router = createAutomationRouter({
    db: db as never,
    automationStore,
    writes: createAutomationWrites({ automationStore, registries: permissiveRegistries({ triggerRegistry, actionRegistry }), authClient, emitHook: async () => {} }),
    triggerRegistry,
    actionRegistry,
    artifactTypeRegistry,
    templateRegistry,
    connectionDirectory: {
      providerNames: async () => new Map(),
      hasConnection: async () => false,
    },
    dispatchDeps,
    signalService,
    logger: dispatchDeps.logger,
    attention: attention
      ? {
          dedupeKeyOf: ({ key }) => key.automationId,
          findActiveMany: attention.findActiveMany as never,
        }
      : undefined,
    targets: targets
      ? {
          outcomeRegistry: targets.outcomeRegistry,
          targetRegistry: targets.targetRegistry as never,
          readerFor: async () => fakeReader,
        }
      : undefined,
    authClient,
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

/**
 * A caller with these global rules and no team grants: an instance is reachable
 * only through the rules (the real auth service answers `hasGlobalAccess` back
 * for an object that is not team-private). `teamAction` gives a team grant at
 * that level on every automation instead.
 */
const asUser = (
  accessRules: string[],
  { teamAction }: { teamAction?: "read" | "operate" | "manage" } = {},
) => {
  const levels = ["read", "operate", "manage"];
  return createMockRpcContext({
    user: { type: "user", id: "u-1", accessRules },
    pluginMetadata: testPluginMetadata({ pluginId: "automation" }),
    auth: {
      check: async ({
        hasGlobalAccess,
        action,
      }: {
        hasGlobalAccess: boolean;
        action: string;
      }) => ({
        hasAccess:
          hasGlobalAccess ||
          (teamAction !== undefined &&
            levels.indexOf(action) <= levels.indexOf(teamAction)),
      }),
      listAccessibleObjectIds: async () => [],
      hasAnyTypeGrant: async () => ({ hasGrant: teamAction !== undefined }),
    } as unknown as RpcContext["auth"],
  });
};
const FORBIDDEN = /FORBIDDEN|Missing access|Access denied/i;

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
      expect(byName.get("A")?.lastRun).toEqual({
        status: "failed",
        startedAt,
        errorMessage: "boom",
        failedSteps: 0,
        problem: "boom",
      });
      expect(byName.get("Never ran")?.lastRun).toBeUndefined();
      // One query for the runs and one for their failed steps, never one per row.
      expect(h.db.selectDistinctOn).toHaveBeenCalledTimes(2);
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

  describe("automation templates", () => {
    it("lists validated templates with their derived requirements", async () => {
      const res = await call(h.router.listAutomationTemplates, undefined, {
        context: h.context,
      });
      expect(res.items).toMatchObject([
        { id: "test.sample-template", requirements: [], ready: true },
      ]);
    });

    it("gets one template with its definition, also by a legacy id", async () => {
      const res = await call(
        h.router.getAutomationTemplate,
        { id: "automation.sample-template" },
        { context: h.context },
      );
      expect(res.id).toBe("test.sample-template");
      expect(res.definition.triggers[0]?.event).toBe("test.incident.created");
    });

    it("rejects an unknown template id", async () => {
      await expect(
        call(h.router.getAutomationTemplate, { id: "nope" }, { context: h.context }),
      ).rejects.toThrow();
    });
  });

  describe("automations that cannot run as written", () => {
    let hh_bad: { id: string } = { id: "" };
    const open = new Map([["bad", { summary: 'When 1: No field "p95LatencyMs".' }]]);
    const seeded = async (hh: RouterHarness) => {
      const fine = await hh.automationStore.create({
        name: "Fine",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      const bad = await hh.automationStore.create({
        name: "Slow checks",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      return { fine, bad };
    };

    it("the list and the page say what is wrong, from one problem-store read", async () => {
      let reads = 0;
      const hh = makeRouter({
        attention: {
          findActiveMany: async (keys) => {
            reads += 1;
            return new Map(
              keys.flatMap((key) => {
                const entry = [...open.values()][0]!;
                return key.automationId === hh_bad.id ? [[key.automationId, entry]] : [];
              }),
            );
          },
        },
      });
      const { fine, bad } = await seeded(hh);
      hh_bad = bad;
      const list = await call(hh.router.listAutomations, { limit: 50, offset: 0 }, { context: hh.context });
      expect(reads).toBe(1);
      const byId = new Map(list.items.map((item) => [item.id, item]));
      expect(byId.get(bad.id)?.needsAttention).toEqual({ reasons: ['When 1: No field "p95LatencyMs".'] });
      expect(byId.get(fine.id)?.needsAttention).toBeUndefined();
      const page = await call(hh.router.getAutomation, { id: bad.id }, { context: hh.context });
      expect(page.needsAttention?.reasons).toEqual(['When 1: No field "p95LatencyMs".']);
    });

    it("a store that cannot be read never takes the list down", async () => {
      const hh = makeRouter({
        attention: {
          findActiveMany: async () => {
            throw new Error("problems unavailable");
          },
        },
      });
      await seeded(hh);
      const list = await call(hh.router.listAutomations, { limit: 50, offset: 0 }, { context: hh.context });
      expect(list.items).toHaveLength(2);
      expect(list.items.every((item) => item.needsAttention === undefined)).toBe(true);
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
      ).rejects.toThrow(/no longer exists/);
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

    // Regression: create / update stored a step config that broke the
    // action's schema (secretEnv: [] for a record); only validateDefinition
    // reported it, and the editor then refused to save the automation.
    it("rejects a step config that breaks the action's schema", async () => {
      const definition: AutomationDefinition = {
        ...sampleDefinition,
        actions: [{ id: "n", enabled: true, continue_on_error: false, action: "test.noop", config: { message: ["not", "a", "string"] } }],
      };
      await expect(
        call(
          h.router.createAutomation,
          { name: "Bad", status: "enabled", definition, runAs: "app-test" },
          { context: h.context },
        ),
      ).rejects.toThrow(/actions\.0\.config\.message/);
    });

    it("checks steps nested in a parallel block", async () => {
      const definition: AutomationDefinition = {
        ...sampleDefinition,
        actions: [
          {
            parallel: [
              { id: "n", enabled: true, continue_on_error: false, action: "test.noop", config: { message: 1 } },
            ],
          },
        ],
      };
      await expect(
        call(
          h.router.createAutomation,
          { name: "Nested", status: "enabled", definition, runAs: "app-test" },
          { context: h.context },
        ),
      ).rejects.toThrow(/actions\.0\.parallel\.0\.config\.message/);
    });

    it("skips steps whose action is not registered on this instance", async () => {
      const definition: AutomationDefinition = {
        ...sampleDefinition,
        actions: [{ id: "x", enabled: true, continue_on_error: false, action: "disabled.plugin_action", config: {} }],
      };
      const res = await call(
        h.router.createAutomation,
        { name: "Unknown action", status: "enabled", definition, runAs: "app-test" },
        { context: h.context },
      );
      expect(res.name).toBe("Unknown action");
    });
  });

  describe("updateAutomation", () => {
    it("rejects a changed definition with an invalid step config", async () => {
      const created = await h.automationStore.create({
        name: "Old",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      await expect(
        call(
          h.router.updateAutomation,
          {
            id: created.id,
            definition: {
              ...sampleDefinition,
              actions: [{ id: "n", enabled: true, continue_on_error: false, action: "test.noop", config: { message: 42 } }],
            },
          },
          { context: h.context },
        ),
      ).rejects.toThrow(/actions\.0\.config\.message/);
    });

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
      ).rejects.toThrow(/no longer exists/);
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
      ).rejects.toThrow(/no longer exists/);
    });
  });

  it("leaves an automation from a Git repository to its repository", async () => {
    const { id } = await h.automationStore.create({
      name: "From Git",
      status: "enabled",
      definition: sampleDefinition,
      runAs: "app-test",
    });
    const isLocked = mock(async () => true);
    const context = { ...h.context, gitopsLock: { isLocked } };
    for (const write of [
      call(h.router.toggleAutomation, { id, enabled: false }, { context }),
      call(h.router.updateAutomation, { id, name: "Renamed" }, { context }),
      call(h.router.deleteAutomation, { id }, { context }),
    ]) {
      await expect(write).rejects.toThrow("Automation is managed in Git");
    }
    expect(isLocked).toHaveBeenCalledWith({ kind: "Automation", entityId: id });
    expect(await h.automationStore.getById(id)).toMatchObject({
      name: "From Git",
      status: "enabled",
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
      ).rejects.toThrow(/no longer exists/);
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
      ).rejects.toThrow(/has no trigger "does-not-exist"/);
    });

    it("finds a trigger without an id by its derived id and by its event", async () => {
      const created = await h.automationStore.create({
        name: "X",
        status: "enabled",
        definition: {
          ...sampleDefinition,
          triggers: [
            { event: "incident.created" },
            { event: "healthcheck.system_degraded" },
          ],
        },
        runAs: "app-test",
      });
      for (const triggerId of ["healthcheck_system_degraded", "healthcheck.system_degraded"]) {
        const res = await call(
          h.router.manualRun,
          { automationId: created.id, triggerId, payload: {} },
          { context: h.context },
        );
        expect(res.runId).toMatch(/^run-/);
      }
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
      ).rejects.toThrow(/no longer exists/);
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
      h.db.update.mockReturnValueOnce({
        set: () => ({
          where: () => ({ returning: async () => [{ id: "r1" }] }),
        }),
      } as never);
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
      ).toEqual({ runId: "r1", automationId: "a1" });
    });

    it("leaves a run that ended by itself meanwhile as it ended", async () => {
      h.db.select.mockReturnValueOnce(
        fluentSelect([{ id: "r1", automationId: "a1", status: "running" }]) as never,
      );
      h.db.update.mockReturnValueOnce({
        set: () => ({ where: () => ({ returning: async () => [] }) }),
      } as never);
      const res = await call(
        h.router.cancelRun,
        { id: "r1", automationId: "a1" },
        { context: h.context },
      );
      expect(res.success).toBe(true);
      expect(
        h.signalService.getRecordedSignalsById(AUTOMATION_RUN_COMPLETED.id),
      ).toEqual([]);
    });
  });

  describe("cancelRun access level (operate)", () => {
    const cancel = (context: RpcContext) =>
      call(h.router.cancelRun, { id: "r1", automationId: "a1" }, { context });

    it("lets everyone who may start a run stop it", async () => {
      for (const context of [
        asUser(["automation.automation.operate"]),
        asUser([], { teamAction: "operate" }),
        asUser(["automation.automation.manage"]),
      ]) {
        // Past the access check: no such run in the empty database.
        await expect(cancel(context)).rejects.toThrow(/no longer exists/);
      }
    });

    it("denies a viewer", async () => {
      for (const context of [
        asUser(["automation.automation.read"]),
        asUser([], { teamAction: "read" }),
      ]) {
        await expect(cancel(context)).rejects.toThrow(FORBIDDEN);
      }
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
        scopeSnapshot: { variables: { count: 2 } },
        iterationScopes: {},
        owner: null,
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
      expect(res.context.artifacts).toEqual({ j: { issue: { key: "P-1" } } });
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

    it("masks a sensitive key exactly like getExampleScope", async () => {
      const automation = await h.automationStore.create({
        name: "Redaction",
        status: "enabled",
        definition: sampleDefinition,
        runAs: "app-test",
      });
      const runRow = {
        id: "run-3",
        automationId: automation.id,
        triggerEventId: "incident.incident.created",
        triggerPayload: { id: "INC-9", apiToken: "tok-123" },
        startedAt: new Date("2026-12-01T10:00:00Z"),
        status: "failed",
      };
      const artifactRows = [
        {
          artifactType: "jira.issue",
          actionId: "j",
          data: { key: "P-1", password: "hunter2" },
          createdAt: new Date(),
        },
      ];
      const selectRunThenArtifacts = () =>
        mock(() => fluentSelect([]))
          .mockImplementationOnce(() => fluentSelect([runRow]))
          .mockImplementationOnce(() => fluentSelect(artifactRows));
      h.dispatchDeps.runStateStore.load = mock(async () => ({
        scopeSnapshot: { variables: { secretToken: "v-1", count: 1 } },
        iterationScopes: {},
        owner: null,
        lastActionPath: null,
        lastHeartbeatAt: new Date(),
      }));

      h.db.select = selectRunThenArtifacts();
      const replay = await call(
        h.router.getRunScopeForReplay,
        { runId: "run-3", automationId: automation.id },
        { context: h.context },
      );
      h.db.select = selectRunThenArtifacts();
      const example = await call(
        h.router.getExampleScope,
        { automationId: automation.id, runId: "run-3" },
        { context: h.context },
      );

      expect(replay.context.trigger?.payload).toEqual({
        id: "INC-9",
        apiToken: "[redacted]",
      });
      expect(replay.context.trigger?.payload).toEqual(example.trigger.payload);
      expect(replay.context.artifacts?.j).toEqual({
        issue: { key: "P-1", password: "[redacted]" },
      });
      expect(replay.context.artifacts?.j).toEqual(example.artifacts.j);
      expect(replay.context.var).toEqual({ secretToken: "[redacted]", count: 1 });
    });

    it("404s on an unknown run id", async () => {
      h.db.select = mock(() => fluentSelect([]));
      await expect(
        call(
          h.router.getRunScopeForReplay,
          { runId: "missing", automationId: "a1" },
          { context: h.context },
        ),
      ).rejects.toThrow(/no longer exists/);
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

  it("rejects a service account in a team the caller is not in", async () => {
    const h = makeRouter({ appTeamIds: ["payments"] });
    const created = await seed(h);
    const edit = (teamIds: string[]) =>
      call(
        h.router.updateAutomation,
        { id: created.id, definition: { ...sampleDefinition, max_runs: 20 } },
        {
          context: createMockRpcContext({
            user: {
              type: "user",
              id: "team-manager",
              accessRules: ["automation.automation.manage"],
              teamIds,
            },
          }),
        },
      );
    await expect(edit([])).rejects.toThrow(/in a team you are not in/);
    await edit(["payments"]);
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

// ─── Outcome targets: save-time RLAC, warnings, catalog ────────────────

describe("outcome targets", () => {
  const OUTCOME_ID = "healthcheck.system_becomes_unhealthy";
  const makeTargets = (readable?: ReadonlySet<string>) => {
    const outcomeRegistry = createOutcomeRegistry();
    outcomeRegistry.register(
      {
        id: "system_becomes_unhealthy",
        shape: "state",
        domain: "health",
        label: "System goes down",
        conditionLabel: "System is down",
        entityKind: entityKind("health"),
        targetDimensions: ["systems", "groups", "environments", "teams"],
        latestInstanceFor: async ({ systemId }) => systemId,
        holds: ({ state }) => state.status === "unhealthy",
        anchor: ({ entityId }) => ({ systemIds: [entityId] }),
        instancesFor: async ({ systemIds }) => [...systemIds],
      },
      testPluginMetadata({ pluginId: "healthcheck" }),
    );
    const providers = Object.values(sampleCatalog({ readable }));
    return {
      outcomeRegistry,
      targetRegistry: {
        ...lookupOf(providers),
        hasProviders: () => true,
        getProviders: () => providers,
      },
    };
  };
  const definition = (target: object): AutomationDefinition =>
    ({
      ...sampleDefinition,
      triggers: [{ event: OUTCOME_ID, target }],
    }) as AutomationDefinition;

  it("validateDefinition reports an unreadable and an unknown target id with paths, and a warning", async () => {
    const h = makeRouter({ targets: makeTargets(new Set(["g_pay", "s1", "s2", "s3"])) });
    const res = await call(
      h.router.validateDefinition,
      { definition: definition({ groups: ["g_pay", "g_web", "g_gone"] }) },
      { context: h.context },
    );
    expect(res.valid).toBe(false);
    expect(res.errors.map((e) => e.path.join(".")).toSorted()).toEqual([
      "triggers.0.target.groups.1",
      "triggers.0.target.groups.2",
    ]);
    const open = makeRouter({ targets: makeTargets() });
    const empty = await call(
      open.router.validateDefinition,
      { definition: definition({ environments: ["e_stage"], exclude: { systems: ["s2", "s6"] } }) },
      { context: open.context },
    );
    expect(empty.valid).toBe(true);
    expect(empty.warnings?.[0]?.message).toContain("matches no systems");
  });

  it("createAutomation refuses a target the caller cannot read, and saves a readable one", async () => {
    const h = makeRouter({ targets: makeTargets(new Set(["g_pay", "s1", "s2", "s3"])) });
    await expect(
      call(
        h.router.createAutomation,
        { name: "x", status: "enabled", definition: definition({ groups: ["g_web"] }), runAs: "app-test" },
        { context: h.context },
      ),
    ).rejects.toThrow(/cannot read group "g_web"/);
    const created = await call(
      h.router.createAutomation,
      { name: "y", status: "enabled", definition: definition({ groups: ["g_pay"] }), runAs: "app-test" },
      { context: h.context },
    );
    expect(created.name).toBe("y");
  });

  it("updateAutomation tolerates a stored id deleted since, but not a new unknown or unreadable one", async () => {
    const h = makeRouter({ targets: makeTargets(new Set(["g_pay", "s1", "s2", "s3"])) });
    const stored = await h.automationStore.create({
      name: "z",
      status: "enabled",
      definition: definition({ groups: ["g_pay", "g_gone"] }),
      runAs: "app-test",
    });
    const kept = await call(
      h.router.updateAutomation,
      { id: stored.id, definition: { ...definition({ groups: ["g_pay", "g_gone"] }), name: "renamed" } },
      { context: h.context },
    );
    expect(kept.definition.name).toBe("renamed");
    await expect(
      call(
        h.router.updateAutomation,
        { id: stored.id, definition: definition({ groups: ["g_pay", "g_other_gone"] }) },
        { context: h.context },
      ),
    ).rejects.toThrow(/Unknown group "g_other_gone"/);
    await expect(
      call(
        h.router.updateAutomation,
        { id: stored.id, definition: definition({ groups: ["g_web"] }) },
        { context: h.context },
      ),
    ).rejects.toThrow(/cannot read group "g_web"/);
  });

  it("listTriggers flags an outcome trigger's aggregate and heldSince support", async () => {
    const h = makeRouter({ targets: makeTargets() });
    const res = await call(h.router.listTriggers, undefined, { context: h.context });
    const outcome = res.items.find((t) => t.qualifiedId === OUTCOME_ID)?.outcome;
    expect(outcome).toMatchObject({ supportsAggregate: true, supportsHeldSince: false });
    expect(res.items.find((t) => t.qualifiedId === "test.incident.created")?.outcome).toBeUndefined();
  });

  it("listOutcomes serves the outcome with trigger, condition and behaviors", async () => {
    const h = makeRouter({ targets: makeTargets() });
    const res = await call(h.router.listOutcomes, undefined, { context: h.context });
    expect(res.items).toEqual([
      expect.objectContaining({
        qualifiedId: OUTCOME_ID,
        label: "System goes down",
        conditionLabel: "System is down",
        conditionOnly: false,
        condition: true,
        behaviors: ["each", "first", "all"],
        supportsAggregate: true,
        supportsHeldSince: false,
      }),
    ]);
  });
});

describe("testStep access", () => {
  const REF = "${{ secrets.PROD }}";
  const MANAGE = "automation.automation.manage";
  const APP_RULE = "incident.incident.manage";
  type Mode = "preview" | "dryRun" | "execute";

  /** An automation whose one step uses a secret, run as an account with `appRules`. */
  async function setup({ appRules = [] }: { appRules?: string[] } = {}) {
    const h = makeRouter({ appAccessRules: appRules });
    const ran = mock((_url: string) => {});
    h.actionRegistry.register(
      defineAction({
        id: "send",
        label: "Send",
        category: "Test",
        config: new Versioned({
          version: 1,
          schema: z.object({
            url: configString({ "x-destination": true }).max(200).describe("URL"),
            token: secret({ id: "token" }).max(200).optional().describe("Token"),
          }),
        }),
        dryRun: async ({ config }) => {
          ran(config.url);
          return { ok: true, dryRun: { summary: "would send" } };
        },
        execute: async ({ config }) => {
          ran(config.url);
          return { ok: true };
        },
      }),
      testPlugin,
    );
    const created = await h.automationStore.create({
      name: "A",
      status: "enabled",
      definition: {
        ...sampleDefinition,
        actions: [
          {
            id: "s",
            action: "test.send",
            enabled: true,
            continue_on_error: false,
            config: { url: "https://a.example", token: REF },
          },
        ],
      },
      runAs: "app-test",
    });
    const test = (
      context: RpcContext,
      { mode, config }: { mode: Mode; config: Record<string, unknown> },
    ) =>
      call(
        h.router.testStep,
        {
          automationId: created.id,
          action: { action: "test.send", config },
          mode,
          confirm: true,
        },
        { context },
      );
    return { ran, test };
  }
  const plain = { url: "https://b.example" };
  const teamManager = asUser([], { teamAction: "manage" });

  it("needs manage in every mode, since the caller supplies the step", async () => {
    const { ran, test } = await setup();
    for (const mode of ["preview", "dryRun", "execute"] as const) {
      for (const context of [
        asUser(["automation.automation.operate"]),
        asUser([], { teamAction: "operate" }),
      ]) {
        await expect(test(context, { mode, config: plain })).rejects.toThrow(FORBIDDEN);
      }
    }
    expect(ran).not.toHaveBeenCalled();
    expect((await test(teamManager, { mode: "execute", config: plain })).executed).toBe(true);
    expect(ran).toHaveBeenCalledTimes(1);
  });

  it("runs only as an account the caller could choose", async () => {
    const { ran, test } = await setup({ appRules: [APP_RULE] });
    for (const mode of ["dryRun", "execute"] as const) {
      await expect(test(teamManager, { mode, config: plain })).rejects.toThrow(
        /not allowed to run an automation as/,
      );
    }
    expect(ran).not.toHaveBeenCalled();
    // A preview runs nothing.
    expect((await test(teamManager, { mode: "preview", config: plain })).success).toBe(true);
    const holder = asUser([MANAGE, APP_RULE]);
    expect((await test(holder, { mode: "execute", config: plain })).executed).toBe(true);
  });

  it("uses a secret only as the saved automation does", async () => {
    const { ran, test } = await setup();
    const refused = [
      { url: "https://b.example", token: REF },
      { url: "https://a.example", token: "${{ secrets.OTHER }}" },
    ];
    for (const mode of ["dryRun", "execute"] as const) {
      for (const config of refused) {
        await expect(test(teamManager, { mode, config })).rejects.toThrow(/PROD|OTHER|token/);
      }
    }
    expect(ran).not.toHaveBeenCalled();
    // The saved step passes the checks; its secret does not exist here.
    const saved = await test(teamManager, {
      mode: "execute",
      config: { url: "https://a.example", token: REF },
    });
    expect(saved.error).toContain("secret");
    // A global manager may use any secret.
    const global = await test(asUser([MANAGE]), { mode: "execute", config: refused[0]! });
    expect(global.error).toContain("secret");
  });
});

describe("checkEvent and the service account", () => {
  const satelliteRead = defineAccessRule({
    plugin: testPluginMetadata({ pluginId: "satellite" }),
    resource: "satellite",
    level: "read",
    label: "Satellite",
    labelPlural: "Satellites",
    description: "Read satellites",
  });
  const payloadSchema = z.object({ satelliteId: z.string() });

  /** Checks a satellite's event for an automation run as an account with `rules`. */
  async function check(rules: string[]) {
    const h = makeRouter({ appAccessRules: rules });
    h.triggerRegistry.register(
      {
        ...defineTrigger({
          id: "disconnected",
          label: "Satellite disconnected",
          category: "Test",
          payloadSchema,
          hook: defineHook({
            plugin: testPluginMetadata({ pluginId: "test" }),
            id: "satellite.disconnected",
            payload: payloadSchema,
          }),
          contextKey: ({ payload }) => payload.satelliteId,
        }),
        entityKind: "satellite",
      },
      testPlugin,
    );
    h.dispatchDeps.resolveRunAsAccess = async () =>
      fakeRunAsAccess({ accessRules: rules });
    h.dispatchDeps.entityResolverFor = (kind) =>
      kind === "satellite"
        ? async (ids) => Object.fromEntries(ids.map((id) => [id, { status: "offline" }]))
        : undefined;
    h.dispatchDeps.entityReadRequirements = ({ kind }) =>
      kind === "satellite" ? [{ rule: satelliteRead, ids: ["sat-1"] }] : undefined;
    const { id: automationId } = await h.automationStore.create({
      name: "A",
      status: "enabled",
      definition: { ...sampleDefinition, triggers: [{ event: "test.disconnected" }] },
      runAs: "app-test",
    });
    return call(
      h.router.checkEvent,
      { automationId, payload: { satelliteId: "sat-1" } },
      { context: h.context },
    );
  }

  it("names what the changed entity asks for, although the payload names no system", async () => {
    const refused = await check([]);
    expect(refused.wouldFire).toBe(false);
    expect(JSON.stringify(refused.triggers)).toContain("satellite.satellite.read");
    expect((await check(["satellite.satellite.read"])).wouldFire).toBe(true);
  });

  /** Checks an event of a trigger with rules and hidden detail of its own. */
  async function checkReport({
    rules,
    payload,
    deleted = false,
  }: {
    rules: string[];
    payload?: { detail: string };
    deleted?: boolean;
  }) {
    const h = makeRouter({ appAccessRules: rules });
    const reportSchema = z.object({ detail: z.string() });
    h.triggerRegistry.register(
      defineTrigger({
        id: "report",
        label: "Report",
        category: "Test",
        payloadSchema: reportSchema,
        hook: defineHook({
          plugin: testPluginMetadata({ pluginId: "test" }),
          id: "satellite.reported",
          payload: reportSchema,
        }),
        requiredAccessRules: [satelliteRead],
        reads: () => [],
        visiblePayload: ({ payload, runAsAccess }) =>
          runAsAccess.holdsRule({ rule: "satellite.satellite.manage" })
            ? payload
            : { detail: "hidden" },
      }),
      testPlugin,
    );
    h.dispatchDeps.resolveRunAsAccess = async () =>
      deleted ? undefined : fakeRunAsAccess({ accessRules: rules });
    const { id: automationId } = await h.automationStore.create({
      name: "A",
      status: "enabled",
      definition: {
        ...sampleDefinition,
        triggers: [
          {
            event: "test.report",
            ...(payload ? { filter: 'trigger.payload.detail == "body"' } : {}),
          },
        ],
      },
      runAs: "app-test",
    });
    return call(
      h.router.checkEvent,
      { automationId, ...(payload ? { payload } : {}) },
      { context: h.context },
    );
  }

  it("filters on what the account sees of the event", async () => {
    const payload = { detail: "body" };
    const read = "satellite.satellite.read";
    expect((await checkReport({ rules: [read], payload })).wouldFire).toBe(false);
    expect(
      (await checkReport({ rules: [read, "satellite.satellite.manage"], payload })).wouldFire,
    ).toBe(true);
  });

  it("checks a sample for all that does not depend on its made-up ids", async () => {
    const missing = await checkReport({ rules: [] });
    expect(missing.source).toBe("sample");
    expect(missing.wouldFire).toBe(false);
    expect(JSON.stringify(missing.triggers)).toContain("satellite.satellite.read");

    const gone = await checkReport({ rules: ["*"], deleted: true });
    expect(gone.wouldFire).toBe(false);
    expect(JSON.stringify(gone.triggers)).toContain("was deleted");

    const allowed = await checkReport({ rules: ["satellite.satellite.read"] });
    expect(allowed.wouldFire).toBe(true);
    expect(JSON.stringify(allowed.triggers)).toContain("was not checked");
  });
});
