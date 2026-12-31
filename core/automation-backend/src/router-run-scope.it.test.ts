import { permissiveRegistries } from "./automation-writes.test-fakes";
/**
 * Integration test for the automation run handlers' anti-spoof scoping against
 * a REAL Postgres. `getRun`, `cancelRun`, and `getRunScopeForReplay` are
 * authorized with `parent` by `automationId`, so the caller proves a grant
 * on the PARENT automation. Each handler MUST additionally scope its
 * `automation_runs` query by that automationId (`WHERE id AND automationId`), or
 * a caller could pair a run id belonging to automation A with an automation B
 * they manage and read/cancel A's run (an IDOR).
 *
 * These tests drive the ACTUAL handlers (via oRPC `call()`) against a real db,
 * proving the scoping holds at the SQL layer: a mismatched automationId yields
 * NOT_FOUND (the run is invisible), while a matched pair succeeds. The mocked-DB
 * unit tests in router.test.ts cannot exercise the real WHERE clause.
 *
 * Gated on CHECKSTACK_IT so it runs in CI (shared compose Postgres) and is
 * skipped in the default `bun test` run, matching the other *.it.test.ts here.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  createMockRpcContext,
  createMockSignalService,
  isIntegrationEnabled,
  mockClient,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { call } from "@orpc/server";
import type { Pool } from "pg";
import { type RpcContext } from "@checkstack/backend-api";
import { testPluginMetadata } from "@checkstack/common";
import { AuthApi } from "@checkstack/auth-common";
import type {
  Automation,
  CreateAutomationInput,
  UpdateAutomationInput,
} from "@checkstack/automation-common";
import * as schema from "./schema";
import { createActionRegistry } from "./action-registry";
import { createArtifactTypeRegistry } from "./artifact-type-registry";
import { createTriggerRegistry } from "./trigger-registry";
import { createAutomationTemplateRegistry } from "./template-registry";
import type { AutomationStore } from "./automation-store";
import { createAutomationRouter } from "./router";
import { createAutomationWrites } from "./automation-writes";
import { makeDispatchDeps } from "./dispatch/test-fixtures";
import { createRunStore } from "./dispatch/run-state";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

const AUTOMATION_A = "auto-a";
const AUTOMATION_B = "auto-b";

let testDb: TestDb<typeof schema>;
let pool: Pool;
let router: ReturnType<typeof createAutomationRouter>;
const context = createMockRpcContext();
/** Automations whose queue a handler asked to look at. */
const drainRequests: string[] = [];

// The run handlers never touch the automation store; a stub that throws on
// every method is a faithful "not used here" (an always-throwing async fn is
// assignable to each method's Promise return type, so no cast is needed).
const unusedStore: AutomationStore = {
  create: async (_input: CreateAutomationInput) => {
    throw new Error("automationStore.create is not used by run handlers");
  },
  update: async (_input: UpdateAutomationInput) => {
    throw new Error("automationStore.update is not used by run handlers");
  },
  delete: async () => {
    throw new Error("automationStore.delete is not used by run handlers");
  },
  toggle: async () => {
    throw new Error("automationStore.toggle is not used by run handlers");
  },
  getById: async () => {
    throw new Error("automationStore.getById is not used by run handlers");
  },
  list: async () => {
    throw new Error("automationStore.list is not used by run handlers");
  },
  listGroups: async () => {
    throw new Error("automationStore.listGroups is not used by run handlers");
  },
  findEnabledByTriggerEvent: async () => {
    throw new Error("not used by run handlers");
  },
  listEnabled: async () => {
    throw new Error("automationStore.listEnabled is not used by run handlers");
  },
};

async function insertRun(row: {
  id: string;
  automationId: string;
  status?: string;
}): Promise<void> {
  await pool.query(
    `INSERT INTO automation_runs
       (id, automation_id, trigger_id, trigger_event_id, trigger_payload, status)
     VALUES ($1, $2, 'incident.created', 'incident.incident.created', '{}'::jsonb, $3)`,
    [row.id, row.automationId, row.status ?? "success"],
  );
}

async function runStatus(id: string): Promise<string | undefined> {
  const res = await pool.query(
    `SELECT status FROM automation_runs WHERE id = $1`,
    [id],
  );
  return res.rows[0]?.status;
}

describe.skipIf(!isIntegrationEnabled())(
  "Automation run handlers anti-spoof scoping (shared Postgres)",
  () => {
    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      pool = testDb.pool;
      const db = testDb.db;
      // The parent automations the seeded runs reference (the real schema's
      // foreign keys require them).
      await pool.query(
        `INSERT INTO automations (id, name, definition)
         VALUES ($1, 'A', '{}'), ($2, 'B', '{}')`,
        [AUTOMATION_A, AUTOMATION_B],
      );

      const { deps: dispatchDeps } = makeDispatchDeps();
      dispatchDeps.requestQueueDrain = async ({ automationId }) => {
        drainRequests.push(automationId);
      };
      const actionRegistry = createActionRegistry();
      // Only used by the runAs bind-authority check, which the run handlers
      // never invoke; the same minimal stub the unit test uses.
      const authClient = mockClient(AuthApi, {
        enrichApplicationPrincipal: async () => null,
      });
      router = createAutomationRouter({
        db,
        automationStore: unusedStore,
        writes: createAutomationWrites({
          automationStore: unusedStore,
          registries: permissiveRegistries({ actionRegistry }),
          authClient,
          emitHook: async () => {},
        }),
        triggerRegistry: createTriggerRegistry(),
        actionRegistry,
        artifactTypeRegistry: createArtifactTypeRegistry(),
        templateRegistry: createAutomationTemplateRegistry(),
        connectionDirectory: {
          providerNames: async () => new Map(),
          hasConnection: async () => false,
        },
        dispatchDeps,
        signalService: createMockSignalService(),
        logger: dispatchDeps.logger,
        authClient,
      });
    });

    afterAll(async () => {
      await testDb?.dispose();
    });

    beforeEach(async () => {
      drainRequests.length = 0;
      await pool.query(
        `TRUNCATE automation_runs,
                 automation_run_steps,
                 automation_artifacts,
                 automation_wait_locks,
                 automation_run_state CASCADE`,
      );
    });

    // ─── getRun ──────────────────────────────────────────────────────────

    it("getRun returns the run when the automationId matches", async () => {
      await insertRun({ id: "run-1", automationId: AUTOMATION_A });

      const res = await call(
        router.getRun,
        { id: "run-1", automationId: AUTOMATION_A },
        { context },
      );
      expect(res.run.id).toBe("run-1");
      expect(res.run.automationId).toBe(AUTOMATION_A);
    });

    it("getRun is NOT_FOUND when the automationId does not own the run", async () => {
      // Run belongs to A; caller is authorized against B (a foreign automation
      // they manage). The spoofed pair must not reveal the run.
      await insertRun({ id: "run-1", automationId: AUTOMATION_A });

      await expect(
        call(
          router.getRun,
          { id: "run-1", automationId: AUTOMATION_B },
          { context },
        ),
      ).rejects.toThrow(/no longer exists/i);
    });

    // ─── cancelRun ───────────────────────────────────────────────────────

    it("cancelRun cancels the run when the automationId matches", async () => {
      await insertRun({
        id: "run-1",
        automationId: AUTOMATION_A,
        status: "running",
      });

      const res = await call(
        router.cancelRun,
        { id: "run-1", automationId: AUTOMATION_A },
        { context },
      );
      expect(res.success).toBe(true);
      expect(await runStatus("run-1")).toBe("cancelled");
    });

    it("cancelRun is NOT_FOUND and leaves the run untouched on a foreign automationId", async () => {
      await insertRun({
        id: "run-1",
        automationId: AUTOMATION_A,
        status: "running",
      });

      await expect(
        call(
          router.cancelRun,
          { id: "run-1", automationId: AUTOMATION_B },
          { context },
        ),
      ).rejects.toThrow(/no longer exists/i);
      // The run was NOT cancelled by the spoofed call.
      expect(await runStatus("run-1")).toBe("running");
    });

    it("cancelRun asks for the next waiting run, only when it canceled one", async () => {
      await insertRun({ id: "waiting-run", automationId: AUTOMATION_A, status: "pending" });
      await insertRun({ id: "over", automationId: AUTOMATION_A, status: "success" });
      const cancel = (id: string, automationId: string) =>
        call(router.cancelRun, { id, automationId }, { context });

      await cancel("over", AUTOMATION_A);
      await expect(cancel("waiting-run", AUTOMATION_B)).rejects.toThrow();
      expect(drainRequests).toEqual([]);

      await cancel("waiting-run", AUTOMATION_A);
      expect(await runStatus("waiting-run")).toBe("cancelled");
      expect(drainRequests).toEqual([AUTOMATION_A]);
    });

    // ─── getRunScopeForReplay ────────────────────────────────────────────

    it("getRunScopeForReplay resolves when the automationId matches", async () => {
      await insertRun({ id: "run-1", automationId: AUTOMATION_A });

      const res = await call(
        router.getRunScopeForReplay,
        { runId: "run-1", automationId: AUTOMATION_A },
        { context },
      );
      // The scope object is returned (shape is handler-defined; presence proves
      // the run was resolved under the matching automationId).
      expect(res).toBeDefined();
    });

    it("getRunScopeForReplay is NOT_FOUND on a foreign automationId", async () => {
      await insertRun({ id: "run-1", automationId: AUTOMATION_A });

      await expect(
        call(
          router.getRunScopeForReplay,
          { runId: "run-1", automationId: AUTOMATION_B },
          { context },
        ),
      ).rejects.toThrow(/no longer exists/i);
    });

    // ─── listRuns ────────────────────────────────────────────────────────

    it("listRuns covers only the runs of automations the caller may read", async () => {
      await insertRun({ id: "run-a", automationId: AUTOMATION_A });
      await insertRun({ id: "run-b", automationId: AUTOMATION_B });
      /** `closed` is a private automation, `team` one a team role opens. */
      const reader = ({
        accessRules,
        closed = [],
        team = [],
      }: {
        accessRules: string[];
        closed?: string[];
        team?: string[];
      }) =>
        createMockRpcContext({
          user: { type: "user", id: "u-1", accessRules },
          pluginMetadata: testPluginMetadata({ pluginId: "automation" }),
          auth: {
            resolveReadScope: async ({
              hasGlobalAccess,
            }: {
              hasGlobalAccess: boolean;
            }) =>
              hasGlobalAccess
                ? { kind: "all" as const, except: closed }
                : { kind: "ids" as const, ids: team },
            hasAnyTypeGrant: async () => ({ hasGrant: team.length > 0 }),
          } as unknown as RpcContext["auth"],
        });
      const list = async (caller: RpcContext, automationId?: string) => {
        const { items, total } = await call(
          router.listRuns,
          { automationId, limit: 50, offset: 0 },
          { context: caller },
        );
        return { ids: items.map(({ id }) => id).toSorted(), total };
      };
      const READ = "automation.automation.read";

      const everything = reader({ accessRules: [READ] });
      expect(await list(everything)).toEqual({ ids: ["run-a", "run-b"], total: 2 });

      const outsider = reader({ accessRules: [READ], closed: [AUTOMATION_B] });
      expect(await list(outsider)).toEqual({ ids: ["run-a"], total: 1 });
      expect(await list(outsider, AUTOMATION_B)).toEqual({ ids: [], total: 0 });

      const member = reader({ accessRules: [], team: [AUTOMATION_B] });
      expect(await list(member)).toEqual({ ids: ["run-b"], total: 1 });

      await expect(list(reader({ accessRules: [] }))).rejects.toThrow();
    });

    // ─── The systems a run is about (LATE-5) ─────────────────────────────

    async function startRun({
      contextKey,
      systems,
    }: {
      contextKey: string | null;
      systems: string[];
    }): Promise<string> {
      return createRunStore(testDb.db).createRun({
        automationId: AUTOMATION_A,
        triggerId: "incident.created",
        triggerEventId: "incident.incident.created",
        triggerPayload: { systemIds: systems },
        contextKey,
        subject: { systems },
      });
    }
    const runsOf = async (systemId: string) => {
      const { automations } = await call(
        router.listRunsForSystem,
        { systemId, limit: 50 },
        { context },
      );
      return automations.flatMap((group) => group.runs.map((run) => run.id));
    };

    it("lists a run started by an incident for every system of the incident", async () => {
      const runId = await startRun({ contextKey: "incident-1", systems: ["orders", "checkout"] });
      expect(await runsOf("orders")).toEqual([runId]);
      expect(await runsOf("checkout")).toEqual([runId]);
      expect(await runsOf("billing")).toEqual([]);
    });

    it("still lists a run whose context key is the system", async () => {
      const runId = await startRun({ contextKey: "orders", systems: [] });
      expect(await runsOf("orders")).toEqual([runId]);
    });

    it("keeps a run listed for its first system after a step moved it on", async () => {
      const runId = await startRun({ contextKey: null, systems: ["orders"] });
      const store = createRunStore(testDb.db);
      await store.updateRunSubject(runId, { systems: ["checkout"] });
      await store.updateRunSubject(runId, { systems: [] });
      expect(await runsOf("orders")).toEqual([runId]);
      expect(await runsOf("checkout")).toEqual([runId]);
    });

    // ─── Runs that went on after a failed step (LATE-4) ──────────────────

    async function insertStep(step: {
      runId: string;
      path: string;
      kind?: string;
      status: string;
      error?: string;
    }): Promise<void> {
      await pool.query(
        `INSERT INTO automation_run_steps (id, run_id, action_path, action_kind, provider_action_id, status, error_message)
         VALUES (gen_random_uuid()::text, $1, $2, $3, $4, $5, $6)`,
        [
          step.runId,
          step.path,
          step.kind ?? "action",
          step.kind ? null : "jira.create_issue",
          step.status,
          step.error ?? null,
        ],
      );
    }

    it("never lists a run with a failed step as succeeded", async () => {
      await insertRun({ id: "clean", automationId: AUTOMATION_A });
      await insertStep({ runId: "clean", path: "actions[0]", status: "success" });
      await insertRun({ id: "partly", automationId: AUTOMATION_A });
      await insertStep({ runId: "partly", path: "actions[0]", kind: "choose", status: "failed", error: "HTTP 401" });
      await insertStep({ runId: "partly", path: "actions[0].choose[0].sequence[0]", status: "failed", error: "HTTP 401" });
      await insertRun({ id: "gated", automationId: AUTOMATION_A });
      await insertStep({ runId: "gated", path: "actions[0]", kind: "sequence", status: "failed", error: "nothing to do" });
      await insertStep({ runId: "gated", path: "actions[0].sequence[0]", kind: "condition", status: "failed", error: "condition gate failed" });

      const list = async (status?: "success" | "finished_with_errors" | "failed") =>
        call(router.listRuns, { automationId: AUTOMATION_A, status, limit: 50, offset: 0 }, { context });
      const ids = async (status: "success" | "finished_with_errors" | "failed") =>
        (await list(status)).items.map((run) => run.id).toSorted();

      expect(await ids("success")).toEqual(["clean", "gated"]);
      expect(await ids("finished_with_errors")).toEqual(["partly"]);
      expect(await ids("failed")).toEqual([]);
      expect((await list("finished_with_errors")).total).toBe(1);

      const partly = (await list()).items.find((run) => run.id === "partly");
      expect(partly?.failedSteps).toBe(1);
      expect(partly?.problem).toContain("The other app did not accept the sign-in.");
      const { run } = await call(
        router.getRun,
        { id: "partly", automationId: AUTOMATION_A },
        { context },
      );
      expect(run.failedSteps).toBe(1);
    });
  },
);
