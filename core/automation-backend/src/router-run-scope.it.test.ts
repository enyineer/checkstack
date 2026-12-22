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
import { type RpcClient } from "@checkstack/backend-api";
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
      ).rejects.toThrow(/not found/i);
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
      ).rejects.toThrow(/not found/i);
      // The run was NOT cancelled by the spoofed call.
      expect(await runStatus("run-1")).toBe("running");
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
      ).rejects.toThrow(/not found/i);
    });
  },
);
