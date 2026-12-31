/**
 * Integration test (real Postgres) for the voice platform: call flow storage
 * with the default-per-scope rule, the stuck-call sweep, and a notification
 * delivered through the `voice` strategy whose acknowledge key press resolves
 * the notification through the platform's direct-acknowledge path.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import {
  deliveryReportServiceRef,
  directAcknowledgeServiceRef,
  notificationStrategyExtensionPoint,
  type DeliveryReportService,
  type NotificationStrategy,
} from "@checkstack/notification-backend-api";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "bun:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path, { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  coreHooks,
  coreServices,
  emitResourceLifecycle,
} from "@checkstack/backend-api";
import type { ConfigService } from "@checkstack/backend-api";
import { createAdvisoryLockService } from "@checkstack/backend-api/host";
import { storageSchema } from "@checkstack/storage-backend";
import {
  createTestFolderStorage,
  storageMigrationsFolder,
} from "@checkstack/storage-backend/testing";
import { pluginMetadata as storageMetadata } from "@checkstack/storage-common";
import {
  Sha256Accumulator,
  bytesToStream,
  defineStorageAdapter,
  storageServiceRef,
  type StorageBackend,
} from "@checkstack/storage-backend-api";
import { testPluginMetadata, Versioned } from "@checkstack/common";
import {
  voiceHooks,
  voiceProviderExtensionPoint,
  wholeSynthesizer,
  type PlaceCallArgs,
  type TtsSynthesizer,
  type VoiceProvider,
} from "@checkstack/voice-backend-api";
import { z } from "zod";
import {
  callRouter,
  callRouterError,
  createHookOutboxTable,
  createOutboxEmitHook,
  createTestPlugin,
  isIntegrationEnabled,
  readHookOutbox,
  provideService,
  stubExtensionPoint,
  userPrincipal,
  withTestDb,
  type TestDb,
  type TestPlugin,
} from "@checkstack/test-utils-backend";
import {
  defaultCallFlowGraph,
  voiceAccess,
  voiceResourceTypes,
  VOICE_NODE_TYPES,
  type FlowGraph,
} from "@checkstack/voice-common";
import voiceBackend from "./index";
import { createCallService } from "./call-service";
import { createMockLogger } from "@checkstack/test-utils-backend";
import type { createVoiceRouter } from "./router";
import { FlowService } from "./flow-service";
import { createBuiltInFlowNodeTypeRegistry } from "./flow-nodes";
import { createProviderHealthStore } from "./provider-health-store";
import { problemKindExtensionPoint } from "@checkstack/problems-backend-api";
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import { phoneProviderProblem } from "@checkstack/voice-common";
import * as schema from "./schema";
import { STUCK_CALL_AFTER_MS, STUCK_CALL_REASON } from "./sweep";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

/**
 * The storage platform for the voice plugin to boot against: the REAL storage
 * service over a temporary folder (see `@checkstack/storage-backend/testing`).
 */
async function createRealStorage() {
  const storageDb = await withTestDb({
    schema: storageSchema,
    migrationsFolder: storageMigrationsFolder,
  });
  const folder = await createTestFolderStorage({
    db: storageDb.db,
    owner: { pluginId: "voice" },
  });
  return {
    storage: folder.storage,
    pluginId: storageMetadata.pluginId,
    async dispose() {
      await folder.dispose();
      await storageDb.dispose();
    },
  };
}

const admin = userPrincipal({
  id: "admin",
  rules: [
    voiceAccess.provider.qualifiedId,
    voiceAccess.callFlow.manage.qualifiedId,
    voiceAccess.callFlow.read.qualifiedId,
  ],
});

const ackFlow = ({ text = "Press 1" }: { text?: string } = {}): FlowGraph => ({
  entryNodeId: "ask",
  nodes: [
    {
      id: "ask",
      type: "voice.keypress",
      prompt: { en: text },
      keys: ["1"],
      timeoutSeconds: 5,
      maxRetries: 0,
    },
    {
      id: "ack",
      type: "voice.action",
      action: "acknowledge",
    },
  ],
  edges: [
    { from: { nodeId: "ask", port: "1" }, to: "ack" },
    { from: { nodeId: "ask", port: "no-answer" }, to: "ask" },
    { from: { nodeId: "ask", port: "invalid" }, to: "ask" },
  ],
});

let testDb: TestDb<typeof schema>;
let flows: FlowService;
let plugin: TestPlugin;
let realStorage: Awaited<ReturnType<typeof createRealStorage>>;
let strategy:
  NotificationStrategy<{ locale: string }, { phoneNumber: string }> | undefined;
const acknowledged: Array<{
  actionId: string;
  userId: string;
  replayKey: string;
  strategyQualifiedId: string;
}> = [];

/** How many of the next acknowledgements fail to be stored. */
let ackFailures = 0;
/** Handles of alerts somebody acknowledged elsewhere. */
const handled = new Set<string>();
const reported: Array<Parameters<DeliveryReportService["report"]>[0]> = [];
/** What the scripted provider's connection check was asked to call. */
const testedNumbers: string[] = [];
let scriptedRegistered = false;

const problems = createInMemoryProblems({ kind: phoneProviderProblem });

const cacheStub = {
  getProvider: () => ({
    get: async () => undefined,
    set: async () => {},
    delete: async () => {},
    deleteByPrefix: async () => 0,
    has: async () => false,
  }),
} as never;

describe.skipIf(!isIntegrationEnabled())(
  "voice platform (shared Postgres)",
  () => {
    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      realStorage = await createRealStorage();
      flows = new FlowService(testDb.db, createBuiltInFlowNodeTypeRegistry());
      plugin = createTestPlugin({
        plugin: voiceBackend,
        database: testDb.db,
        services: [
          provideService(
            coreServices.advisoryLock,
            createAdvisoryLockService(testDb.pool),
          ),
          provideService(coreServices.cacheManager, cacheStub),
          provideService(storageServiceRef, realStorage.storage),
          provideService(directAcknowledgeServiceRef, {
            acknowledge: async (args) => {
              acknowledged.push(args);
              if (ackFailures > 0) {
                ackFailures--;
                return { status: "failed", message: "database is down" };
              }
              return { status: "done", message: "Acknowledged" };
            },
            isStillNeeded: async ({ actionId }) => !handled.has(actionId),
          }),
          provideService(deliveryReportServiceRef, {
            report: async (report) => void reported.push(report),
          }),
        ],
        extensionPoints: [
          stubExtensionPoint(notificationStrategyExtensionPoint, {
            register: (registered: unknown) => {
              strategy = registered as typeof strategy;
            },
          } as never),
          stubExtensionPoint(problemKindExtensionPoint, {
            register: () => problems.handle,
          } as never),
        ],
      });
      await plugin.boot();
    });
    afterAll(async () => {
      await testDb?.dispose();
      await realStorage?.dispose();
    });
    beforeEach(async () => {
      await testDb.pool.query(
        "TRUNCATE call_flows, call_records, provider_health",
      );
      acknowledged.length = 0;
      ackFailures = 0;
      handled.clear();
      reported.length = 0;
      for (const worker of plugin.workers) worker.enqueued.length = 0;
      plugin.emittedHooks.length = 0;
    });

    describe("call flows", () => {
      it("makes the first flow of a scope its default and moves the default on request", async () => {
        const first = await flows.create({
          input: { name: "A", graph: ackFlow() },
        });
        const second = await flows.create({
          input: { name: "B", graph: ackFlow() },
        });
        expect([first.isDefault, second.isDefault]).toEqual([true, false]);

        await flows.update({ input: { id: second.id, isDefault: true } });
        const { rows } = await testDb.pool.query(
          "SELECT name, is_default FROM call_flows ORDER BY name",
        );
        expect(rows).toEqual([
          { name: "A", is_default: false },
          { name: "B", is_default: true },
        ]);
      });

      it("keeps one default per scope: a team's default does not touch the global one", async () => {
        const global = await flows.create({
          input: { name: "Global", graph: ackFlow() },
        });
        const team = await flows.create({
          input: { name: "Team", teamId: "team-1", graph: ackFlow() },
        });
        const team2 = await flows.create({
          input: { name: "Team 2", teamId: "team-2", graph: ackFlow() },
        });
        expect([global.isDefault, team.isDefault, team2.isDefault]).toEqual([
          true,
          true,
          true,
        ]);
        const { rows } = await testDb.pool.query(
          "SELECT coalesce(team_id, '') AS scope, count(*)::int AS defaults FROM call_flows WHERE is_default GROUP BY 1 ORDER BY 1",
        );
        expect(rows).toEqual([
          { scope: "", defaults: 1 },
          { scope: "team-1", defaults: 1 },
          { scope: "team-2", defaults: 1 },
        ]);
      });

      it("refuses a second default in one scope at the database, not only in the service", async () => {
        await flows.create({ input: { name: "A", graph: ackFlow() } });
        await expect(
          testDb.pool.query(
            `INSERT INTO call_flows (id, name, team_id, is_default, graph) VALUES ('x', 'X', NULL, true, '{}'::jsonb)`,
          ),
        ).rejects.toThrow();
      });

      it("refuses to unset or delete a default, and deletes a non-default flow", async () => {
        const first = await flows.create({
          input: { name: "A", graph: ackFlow() },
        });
        const second = await flows.create({
          input: { name: "B", graph: ackFlow() },
        });
        await expect(
          flows.update({ input: { id: first.id, isDefault: false } }),
        ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
        await expect(flows.remove({ id: first.id })).rejects.toMatchObject({
          code: "PRECONDITION_FAILED",
        });
        await flows.remove({ id: second.id });
        await expect(flows.get({ id: second.id })).rejects.toMatchObject({
          code: "NOT_FOUND",
        });
      });

      it("deletes a team's default flow, and every flow of a deleted team", async () => {
        const global = await flows.create({
          input: { name: "Global", graph: ackFlow() },
        });
        const own = await flows.create({
          input: { name: "Team", teamId: "team-1", graph: ackFlow() },
        });
        expect(own.isDefault).toBe(true);
        await flows.remove({ id: own.id });
        expect(await flows.resolve({ teamId: "team-1" })).toMatchObject({
          id: global.id,
        });

        const again = await flows.create({
          input: { name: "Again", teamId: "team-1", graph: ackFlow() },
        });
        const kept = await flows.create({
          input: { name: "Kept", teamId: "team-2", graph: ackFlow() },
        });
        expect(await flows.removeOfTeams({ teamIds: ["team-1"] })).toEqual([
          again.id,
        ]);
        await expect(flows.get({ id: kept.id })).resolves.toBeDefined();
        await expect(flows.get({ id: global.id })).resolves.toBeDefined();
      });

      it("resolves the requested flow, then the team default, then the global default, then the built-in text", async () => {
        expect((await flows.resolve({ teamId: "team-1" })).source).toBe(
          "built-in",
        );
        const global = await flows.create({
          input: { name: "Global", graph: ackFlow({ text: "global" }) },
        });
        expect(await flows.resolve({ teamId: "team-1" })).toMatchObject({
          id: global.id,
          source: "global-default",
        });
        const team = await flows.create({
          input: {
            name: "Team",
            teamId: "team-1",
            graph: ackFlow({ text: "team" }),
          },
        });
        expect(await flows.resolve({ teamId: "team-1" })).toMatchObject({
          id: team.id,
          source: "team-default",
        });
        expect(await flows.resolve({ teamId: "team-9" })).toMatchObject({
          id: global.id,
        });
        const other = await flows.create({
          input: { name: "Other", graph: ackFlow({ text: "other" }) },
        });
        expect(
          await flows.resolve({ teamId: "team-1", requestedFlowId: other.id }),
        ).toMatchObject({ id: other.id, source: "requested" });
      });

      it("keeps a flow's language: a German flow needs German texts, and resolves as German", async () => {
        await expect(
          flows.create({
            input: { name: "Deutsch", language: "de", graph: ackFlow() },
          }),
        ).rejects.toThrow("in German");
        const german = await flows.create({
          input: {
            name: "Deutsch",
            language: "de",
            graph: defaultCallFlowGraph({ language: "de" }),
          },
        });
        expect(german.language).toBe("de");
        expect(
          await flows.resolve({ requestedFlowId: german.id }),
        ).toMatchObject({ id: german.id, language: "de" });
        // Changing the language needs the texts in the new one, and keeps the row.
        await expect(
          flows.update({ input: { id: german.id, language: "en" } }),
        ).rejects.toThrow("in English");
        const renamed = await flows.update({
          input: { id: german.id, name: "Alarmanruf" },
        });
        expect(renamed.language).toBe("de");
        const [summary] = await flows.list({ scope: { kind: "all", except: [] } });
        expect(summary?.language).toBe("de");
      });

      it("rejects a connection to a node that does not exist, through the API, and stores nothing", async () => {
        const router = plugin.routerAt<ReturnType<typeof createVoiceRouter>>();
        const bad: FlowGraph = {
          ...ackFlow(),
          edges: ackFlow().edges.map((edge) =>
            edge.from.port === "1" ? { ...edge, to: "missing" } : edge,
          ),
        };
        const error = await callRouterError({
          procedure: router.createCallFlow,
          input: { name: "Broken", graph: bad },
          as: admin,
        });
        expect(error).toMatchObject({ code: "BAD_REQUEST" });
        expect(String((error as { message?: string }).message)).toContain(
          "goes to a step that no longer exists",
        );
        const created = await callRouter({
          procedure: router.createCallFlow,
          input: { name: "Fine", graph: ackFlow() },
          as: admin,
        });
        expect(created.name).toBe("Fine");
        const { rows } = await testDb.pool.query(
          "SELECT count(*)::int AS n FROM call_flows",
        );
        expect(rows[0]?.n).toBe(1);
      });
    });

    describe("call flow lifecycle events are atomic with the write (real outbox table)", () => {
      const outbox = createOutboxEmitHook();
      const outboxRows = () => readHookOutbox({ pool: testDb.pool });
      const flowCount = async () =>
        (
          await testDb.pool.query<{ n: number }>(
            "SELECT count(*)::int AS n FROM call_flows",
          )
        ).rows[0]!.n;

      beforeAll(async () => {
        await createHookOutboxTable({ pool: testDb.pool });
      });
      beforeEach(async () => {
        outbox.failAfterInsert({ enabled: false });
        await testDb.pool.query("DELETE FROM hook_outbox");
      });

      it("create, update and delete through the API each commit the flow with its outbox event", async () => {
        const router = plugin.routerAt<ReturnType<typeof createVoiceRouter>>();
        const context = { emitHook: outbox.emitHook };
        const created = await callRouter({
          procedure: router.createCallFlow,
          input: { name: "Atomic", graph: ackFlow() },
          as: admin,
          context,
        });
        expect(await outboxRows()).toEqual([
          {
            hook_id: coreHooks.resourceCreated.id,
            payload: {
              resourceType: voiceResourceTypes.callFlow,
              ids: [created.id],
            },
          },
        ]);

        // A second flow, then a rename of the non-default one: only `updated` follows.
        const second = await callRouter({
          procedure: router.createCallFlow,
          input: { name: "Second", graph: ackFlow() },
          as: admin,
          context,
        });
        await testDb.pool.query("DELETE FROM hook_outbox");
        await callRouter({
          procedure: router.updateCallFlow,
          input: { id: second.id, name: "Renamed" },
          as: admin,
          context,
        });
        expect(await outboxRows()).toEqual([
          {
            hook_id: coreHooks.resourceUpdated.id,
            payload: {
              resourceType: voiceResourceTypes.callFlow,
              ids: [second.id],
              changedFields: ["name"],
            },
          },
        ]);

        await testDb.pool.query("DELETE FROM hook_outbox");
        await callRouter({
          procedure: router.deleteCallFlow,
          input: { id: second.id },
          as: admin,
          context,
        });
        expect(await outboxRows()).toEqual([
          {
            hook_id: coreHooks.resourceDeleted.id,
            payload: {
              resourceType: voiceResourceTypes.callFlow,
              ids: [second.id],
            },
          },
        ]);
        expect(await flowCount()).toBe(1);
      });

      it("an emission that fails after its insert rolls back the flow and the outbox row", async () => {
        const router = plugin.routerAt<ReturnType<typeof createVoiceRouter>>();
        const context = { emitHook: outbox.emitHook };
        const kept = await callRouter({
          procedure: router.createCallFlow,
          input: { name: "Kept", graph: ackFlow() },
          as: admin,
          context,
        });
        const second = await callRouter({
          procedure: router.createCallFlow,
          input: { name: "Second", graph: ackFlow() },
          as: admin,
          context,
        });
        await testDb.pool.query("DELETE FROM hook_outbox");

        outbox.failAfterInsert({ enabled: true });
        await expect(
          callRouter({
            procedure: router.createCallFlow,
            input: { name: "Never stored", graph: ackFlow() },
            as: admin,
            context,
          }),
        ).rejects.toThrow("fails after the outbox insert");
        await expect(
          callRouter({
            procedure: router.updateCallFlow,
            input: { id: second.id, name: "Never renamed" },
            as: admin,
            context,
          }),
        ).rejects.toThrow("fails after the outbox insert");
        await expect(
          callRouter({
            procedure: router.deleteCallFlow,
            input: { id: second.id },
            as: admin,
            context,
          }),
        ).rejects.toThrow("fails after the outbox insert");

        expect(await outboxRows()).toEqual([]);
        const { rows } = await testDb.pool.query(
          "SELECT name FROM call_flows ORDER BY name",
        );
        expect(rows).toEqual([{ name: "Kept" }, { name: "Second" }]);
        expect(kept.isDefault).toBe(true);
      });
    });

    async function useFakeProvider({ script }: { script: string }) {
      const router = plugin.routerAt<ReturnType<typeof createVoiceRouter>>();
      await callRouter({
        procedure: router.setProviderConfig,
        input: { providerId: "voice.fake", config: { script } },
        as: admin,
      });
      await callRouter({
        procedure: router.setActiveProvider,
        input: { providerId: "voice.fake" },
        as: admin,
      });
    }

    const sendContext = ({
      notificationId,
      ackActionId,
      about,
    }: {
      notificationId: string;
      ackActionId: string;
      /** More of the notification than the plain alert. */
      about?: Record<string, unknown>;
    }) =>
      ({
        user: { userId: "alice" },
        contact: "+4915123456789",
        notificationId,
        notification: {
          type: "notification",
          title: "High error rate",
          importance: "critical",
          subjects: [{ kind: "catalog.system", id: "s1", name: "Checkout" }],
          interactive: { acknowledge: { actionId: ackActionId } },
          ...about,
        },
        strategyConfig: {},
        userConfig: { phoneNumber: "+4915123456789" },
        layoutConfig: undefined,
        logger: console,
      }) as never;

    async function placeQueuedCalls() {
      const worker = plugin.workers.find(
        (entry) => entry.definition.id === "place-call",
      )!;
      const queued = worker.enqueued.splice(0);
      for (const data of queued)
        await plugin.runWorker({ id: "place-call", data });
      return queued.length;
    }

    /** What the next calls of the scripted phone provider run into, in order. */
    const script: Array<"busy" | "failed" | "answered" | "sign-in" | "reach"> =
      [];
    const placed: Array<{ callId: string; said: string }> = [];
    let duringCall: (() => Promise<void>) | undefined;
    /** Set to press 1 on an answered call; runs while the call is still up. */
    let afterKey: (() => Promise<void>) | undefined;

    async function useScriptedProvider(...outcomes: typeof script) {
      script.splice(0, script.length, ...outcomes);
      placed.length = 0;
      duringCall = undefined;
      afterKey = undefined;
      const providerId = "test-plugin.scripted";
      if (!scriptedRegistered) {
        scriptedRegistered = true;
        plugin
          .extensionPointHandle({
            ref: voiceProviderExtensionPoint,
            contributor: testPluginMetadata({ pluginId: "test-plugin" }),
          })
          .register({
            id: "scripted",
            label: "Scripted",
            config: new Versioned({ version: 1, schema: z.object({}) }),
            placeCall: async ({ request, onEvent }) => {
              const said = request.flow.nodes.find(
                (node) => node.id === request.flow.entryNodeId,
              );
              placed.push({ callId: request.callId, said: String(said?.text) });
              const event = {
                callId: request.callId,
                at: new Date().toISOString(),
              };
              await onEvent({ ...event, type: "ringing" });
              await duringCall?.();
              const outcome = script.shift() ?? "answered";
              if (outcome === "answered")
                await onEvent({ ...event, type: "answered" });
              if (outcome === "answered" && afterKey) {
                const stepId = request.flow.nodes.find(
                  (node) => node.type === "voice.keypress",
                )!.id;
                await onEvent({
                  ...event,
                  type: "digits",
                  stepId,
                  digits: "1",
                });
                await afterKey();
              }
              await onEvent(
                outcome === "answered"
                  ? { ...event, type: "completed" }
                  : outcome === "busy"
                    ? { ...event, type: "busy" }
                    : {
                        ...event,
                        type: "failed",
                        failure:
                          outcome === "sign-in" || outcome === "reach"
                            ? {
                                cause: "provider",
                                stage: outcome,
                                message: "trunk is down",
                              }
                            : { cause: "unknown", message: "trunk is down" },
                      },
              );
            },
            testConnection: async ({ to }) => {
              testedNumbers.push(to);
              return {
                ok: false,
                message: "Nobody picked up.",
                failure: { cause: "callee", message: "Nobody picked up." },
              };
            },
          });
      }
      const router = plugin.routerAt<ReturnType<typeof createVoiceRouter>>();
      await callRouter({
        procedure: router.setProviderConfig,
        input: { providerId, config: {} },
        as: admin,
      });
      await callRouter({
        procedure: router.setActiveProvider,
        input: { providerId },
        as: admin,
      });
    }

    const notify = async (id: string) => {
      const result = await strategy!.send(
        sendContext({ notificationId: id, ackActionId: `handle-${id}` }),
      );
      // The next alert is newer. Two in one millisecond have no order of their own.
      await Bun.sleep(2);
      return result;
    };
    const age = ({ minutes }: { minutes: number }) =>
      testDb.pool.query(
        "UPDATE call_records SET created_at = created_at - ($1 || ' minutes')::interval, updated_at = updated_at - ($1 || ' minutes')::interval",
        [String(minutes)],
      );
    const callsOf = async () =>
      (
        await testDb.pool.query<{
          notification_id: string;
          status: string;
          attempt: number;
          timeline: string;
        }>(
          "SELECT notification_id, status, attempt, timeline::text AS timeline FROM call_records ORDER BY notification_id, attempt",
        )
      ).rows;
    const summary = async () =>
      (await callsOf()).map(
        (row) => `${row.notification_id}/${row.attempt}: ${row.status}`,
      );
    /** The reports the hook listener makes to the notification platform. */
    async function deliverFinishedHooks() {
      for (const { hook, payload } of plugin.emittedHooks.splice(0)) {
        if (hook === voiceHooks.callFinished.id)
          await plugin.fireHook({
            hook: voiceHooks.callFinished,
            payload: payload as never,
          });
      }
      return reported.splice(0);
    }

    it("keeps what the alert knows with the call, and with its redial", async () => {
      await useScriptedProvider("busy", "answered");
      await strategy!.send(
        sendContext({
          notificationId: "ctx",
          ackActionId: "handle-ctx",
          about: {
            subjects: [
              { kind: "catalog.system", id: "sys-1", name: "Checkout" },
            ],
            references: [{ kind: "problems.problem", id: "p-1" }],
            timeZone: "Europe/Berlin",
          },
        }),
      );
      await placeQueuedCalls();
      await placeQueuedCalls();
      const context = {
        facts: { system: "sys-1", problem: "p-1" },
        scheduleTimeZone: "Europe/Berlin",
      };
      const { rows } = await testDb.pool.query(
        "SELECT attempt, context FROM call_records ORDER BY attempt",
      );
      expect(rows).toEqual([
        { attempt: 1, context },
        { attempt: 2, context },
      ]);
    });

    describe("which calls are placed", () => {
      it("does not place a call that waited for more than 15 minutes, and says why", async () => {
        await useScriptedProvider();
        await notify("late");
        await age({ minutes: 16 });
        await placeQueuedCalls();
        expect(placed).toEqual([]);
        expect(await summary()).toEqual(["late/1: failed"]);
        expect(await deliverFinishedHooks()).toMatchObject([
          {
            notificationId: "late",
            result: {
              ok: false,
              error: expect.stringContaining(
                "could not start within 15 minutes",
              ),
            },
            willRetry: false,
          },
        ]);
      });

      it("announces what piled up for one person in one call", async () => {
        await useScriptedProvider();
        for (const id of ["a", "b", "c"]) await notify(id);
        expect(await placeQueuedCalls()).toBe(3);
        expect(placed).toHaveLength(1);
        expect(placed[0]?.said).toContain("You have 3 new alerts.");
        expect(await summary()).toEqual([
          "a/1: completed",
          "b/1: completed",
          "c/1: completed",
        ]);
        const reports = await deliverFinishedHooks();
        expect(
          reports.map((report) => report.notificationId).toSorted(),
        ).toEqual(["a", "b", "c"]);
        expect(reports.every((report) => report.result.ok)).toBe(true);
      });

      it("two pods asked at once place one call", async () => {
        await useScriptedProvider();
        await notify("a");
        await notify("b");
        const worker = plugin.workers.find(
          (entry) => entry.definition.id === "place-call",
        )!;
        const jobs = worker.enqueued.splice(0);
        await Promise.all(
          [...jobs, ...jobs].map((data) =>
            plugin.runWorker({ id: "place-call", data }),
          ),
        );
        await placeQueuedCalls();
        expect(placed).toHaveLength(1);
        expect(await summary()).toEqual(["a/1: completed", "b/1: completed"]);
      });

      it("an alert during a call waits for its end, then gets its own call", async () => {
        await useScriptedProvider();
        await notify("first");
        duringCall = async () => {
          duringCall = undefined;
          await notify("second");
          await placeQueuedCalls();
          expect(placed).toHaveLength(1);
        };
        await placeQueuedCalls();
        expect(placed).toHaveLength(1);
        // The end of the first call queued it again.
        expect(await placeQueuedCalls()).toBe(1);
        expect(placed).toHaveLength(2);
        expect(await summary()).toEqual([
          "first/1: completed",
          "second/1: completed",
        ]);
      });

      it("skips an alert somebody took care of while its call waited", async () => {
        await useScriptedProvider();
        await notify("gone");
        await notify("open");
        handled.add("handle-gone");
        await placeQueuedCalls();
        expect(placed).toHaveLength(1);
        expect(placed[0]?.said).not.toContain("new alerts");
        const rows = await callsOf();
        expect(rows.map((row) => row.status)).toEqual([
          "completed",
          "completed",
        ]);
        expect(rows[0]?.timeline).toContain("already took care");
      });
    });

    describe("the speech is prepared before the number is dialed", () => {
      const nodes = createBuiltInFlowNodeTypeRegistry();
      const graph: FlowGraph = {
        entryNodeId: "a",
        edges: [
          { from: { nodeId: "a", port: "next" }, to: "ask" },
          { from: { nodeId: "ask", port: "1" }, to: "b" },
          { from: { nodeId: "ask", port: "no-answer" }, to: "end" },
          { from: { nodeId: "ask", port: "invalid" }, to: "ask" },
        ],
        nodes: [
          {
            id: "a",
            type: "voice.say",
            source: "assistant",
            text: {},
            instruction: { en: "Sum it up" },
            fallback: { en: "An alert." },
          },
          {
            id: "ask",
            type: "voice.keypress",
            prompt: { en: "Press 1 to acknowledge." },
            keys: ["1"],
            timeoutSeconds: 5,
            maxRetries: 0,
          },
          {
            id: "b",
            type: "voice.action",
            action: "acknowledge",
            confirm: { en: "Goodbye." },
          },
          { id: "end", type: "voice.hangup" },
        ],
      };
      const order: string[] = [];
      const firstSentenceMs: number[] = [];

      function harness({
        synthesize,
        maxMs,
        whilePreparing,
      }: {
        synthesize: TtsSynthesizer["synthesize"];
        maxMs?: number;
        whilePreparing?: (callId: string) => Promise<void>;
      }) {
        order.length = 0;
        firstSentenceMs.length = 0;
        const callId = crypto.randomUUID();
        const provider: VoiceProvider = {
          id: "test-plugin.speaking",
          label: "Speaking",
          capabilities: { usesPlatformSpeech: true },
          config: new Versioned({ version: 1, schema: z.object({}) }),
          placeCall: async ({ tts, request, onEvent }: PlaceCallArgs) => {
            order.push("dial");
            expect(await service.hasLiveCall(live())).toBe(true);
            const started = performance.now();
            // A provider asks for the flow's own words, here the fallback.
            const entry = request.flow.nodes[0]!;
            for await (const _piece of tts.synthesizeStream({
              text: String(entry.text),
              locale: request.locale,
            })) {
              firstSentenceMs.push(performance.now() - started);
              break;
            }
            const event = { callId, at: new Date().toISOString() };
            await onEvent({ ...event, type: "answered" });
            await onEvent({ ...event, type: "completed" });
          },
          testConnection: async () => ({
            ok: true,
            checked: "reach",
            message: "ok",
          }),
        };
        const live = () => ({ providerId: provider.id, now: new Date() });
        const service = createCallService({
          db: testDb.db,
          logger: createMockLogger(),
          flows,
          flowNodes: nodes,
          providers: {
            register: () => {},
            get: () => provider,
            list: () => [provider],
          },
          providerConfig: {
            resolve: async () => ({}),
            isConfigured: async () => true,
            getActiveId: async () => provider.id,
          } as never,
          tts: wholeSynthesizer({
            synthesize: async (args) => {
              await whilePreparing?.(callId);
              const result = await synthesize(args);
              order.push(`spoken: ${args.text}`);
              return result;
            },
          }),
          prepareBeforeDialMs: maxMs,
          stt: {} as never,
          directAcknowledge: () =>
            ({
              isStillNeeded: async ({ actionId }: { actionId: string }) =>
                !handled.has(actionId),
            }) as never,
          monitor: { observe: async () => {} },
          conversationEngine: () =>
            ({
              isAvailable: async () => true,
              compose: async () => {
                await Bun.sleep(60);
                order.push("written");
                return { text: "A written summary." };
              },
            }) as never,
          calleeTimeZone: async () => undefined,
          assistantConnectionId: async () => "connection",
          thinkingSoundEnabled: async () => true,
          fillerPhrasesEnabled: async () => true,
          bargeInEnabled: async () => true,
          enqueue: async () => {},
          onFinished: async () => {},
        });
        return {
          service,
          async run() {
            await service.requestCall({
              callId,
              userId: "alice",
              to: "+4915123456789",
              graph,
              variables: {},
              ackActionId: "handle-prep",
              strategyQualifiedId: "voice.voice",
            });
            await service.runCall({ callId });
          },
          live,
          record: async () => (await service.getRecord({ callId }))!,
        };
      }

      const audio = () => ({
        audio: new Uint8Array(160),
        format: "pcm_s16le_8k" as const,
        durationMs: 10,
      });
      const slow = async () => {
        await Bun.sleep(40);
        return audio();
      };

      it("dials after the assistant wrote and the voice spoke, with the first sentence ready", async () => {
        const call = harness({ synthesize: slow });
        await call.run();
        const dialed = order.indexOf("dial");
        for (const step of [
          "written",
          "spoken: A written summary.",
          "spoken: Goodbye.",
        ]) {
          expect(order.indexOf(step)).toBeGreaterThanOrEqual(0);
          expect(order.indexOf(step)).toBeLessThan(dialed);
        }
        expect(firstSentenceMs[0]).toBeLessThan(30);
      });

      it("dials after the limit when the voice hangs", async () => {
        const hung = Promise.withResolvers<void>();
        const call = harness({
          maxMs: 200,
          synthesize: async ({ text }) => {
            if (text === "Goodbye.") await hung.promise;
            return audio();
          },
        });
        const started = performance.now();
        try {
          await call.run();
        } finally {
          hung.resolve();
        }
        expect(order).toContain("dial");
        expect(order).not.toContain("spoken: Goodbye.");
        expect(performance.now() - started).toBeLessThan(2000);
      });

      it("does not count as a live call while it prepares", async () => {
        const seen: boolean[] = [];
        const call: ReturnType<typeof harness> = harness({
          synthesize: slow,
          whilePreparing: async () => {
            seen.push(await call.service.hasLiveCall(call.live()));
          },
        });
        await call.run();
        expect(seen.length).toBeGreaterThan(0);
        expect(seen).not.toContain(true);
      });

      it("does not dial for an alert somebody took care of meanwhile, and says so", async () => {
        const call = harness({
          synthesize: slow,
          whilePreparing: async () => void handled.add("handle-prep"),
        });
        await call.run();
        expect(order).not.toContain("dial");
        const record = await call.record();
        expect(record.status).toBe("completed");
        expect(record.timeline.at(-1)?.detail).toBe(
          "Not called: somebody already took care of this alert",
        );
      });

      it("does not dial a call that was ended while it prepared", async () => {
        const call = harness({
          synthesize: slow,
          whilePreparing: async (callId) => {
            await testDb.pool.query(
              "UPDATE call_records SET status = 'completed' WHERE call_id = $1",
              [callId],
            );
          },
        });
        await call.run();
        expect(order).not.toContain("dial");
      });
    });

    describe("a call that reaches nobody", () => {
      it("is placed again after a busy line, and only the last failure is final", async () => {
        await useScriptedProvider("busy", "failed", "busy");
        await notify("n");
        for (let round = 0; round < 5; round++) await placeQueuedCalls();
        expect(placed).toHaveLength(3);
        expect(await summary()).toEqual([
          "n/1: busy",
          "n/2: failed",
          "n/3: busy",
        ]);
        expect(await deliverFinishedHooks()).toMatchObject([
          {
            result: { ok: false, error: "The line was busy" },
            willRetry: true,
          },
          {
            result: { ok: false, error: "The call failed: trunk is down" },
            willRetry: true,
          },
          {
            result: { ok: false, error: "The line was busy" },
            willRetry: false,
          },
        ]);
      });

      it("does not dial again when the provider rejects the sign-in", async () => {
        await useScriptedProvider("sign-in");
        await notify("a");
        await notify("b");
        for (let round = 0; round < 3; round++) await placeQueuedCalls();
        // One wrong sign-in, not one per redial or covered alert.
        expect(placed).toHaveLength(1);
        expect(await summary()).toEqual(["a/1: failed", "b/1: failed"]);
        expect(await deliverFinishedHooks()).toMatchObject([
          { willRetry: false },
          { willRetry: false },
        ]);
      });

      it("dials once more when the provider cannot be reached", async () => {
        await useScriptedProvider("reach", "reach", "answered");
        await notify("a");
        await notify("b");
        for (let round = 0; round < 4; round++) await placeQueuedCalls();
        expect(placed).toHaveLength(2);
        expect(await summary()).toEqual([
          "a/1: failed",
          "a/2: failed",
          "b/2: failed",
        ]);
      });

      it("hands the alerts it covered to the next call", async () => {
        await useScriptedProvider("busy", "answered");
        await notify("a");
        await notify("b");
        await placeQueuedCalls();
        await placeQueuedCalls();
        expect(placed).toHaveLength(2);
        expect(placed[1]?.said).toContain("You have 2 new alerts.");
        expect(await summary()).toEqual([
          "a/1: busy",
          "a/2: completed",
          "b/2: completed",
        ]);
      });

      it("still calls about the other alerts when somebody takes care of the first one before the redial", async () => {
        await useScriptedProvider("busy", "answered");
        await notify("a");
        await notify("b");
        await notify("c");
        await placeQueuedCalls();
        handled.add("handle-a");
        await placeQueuedCalls();
        expect(placed).toHaveLength(2);
        expect(placed[1]?.said).toContain("You have 2 new alerts.");
        expect(await summary()).toEqual([
          "a/1: busy",
          "a/2: completed",
          "b/2: completed",
          "c/2: completed",
        ]);
        const last = Object.fromEntries(
          (await deliverFinishedHooks()).map((report) => [
            report.notificationId,
            report,
          ]),
        );
        expect(last.a).toMatchObject({
          result: {
            ok: true,
            notNeeded: expect.stringContaining("Not called"),
          },
          willRetry: false,
        });
        expect(last.b?.result).toEqual({ ok: true });
        expect(last.c?.result).toEqual({ ok: true });
      });

      it("looks at every alert that takes over: handled ones are skipped in turn", async () => {
        await useScriptedProvider("busy", "answered");
        for (const id of ["a", "b", "c"]) await notify(id);
        await placeQueuedCalls();
        handled.add("handle-a");
        handled.add("handle-b");
        await placeQueuedCalls();
        expect(placed).toHaveLength(2);
        expect(placed[1]?.said).not.toContain("new alerts");
        expect(await summary()).toEqual([
          "a/1: busy",
          "a/2: completed",
          "b/2: completed",
          "c/2: completed",
        ]);
      });

      it("does not announce a covered alert somebody took care of before the redial", async () => {
        await useScriptedProvider("busy", "busy", "answered");
        for (const id of ["a", "b", "c"]) await notify(id);
        await placeQueuedCalls();
        expect(placed[0]?.said).toContain("You have 3 new alerts.");
        handled.add("handle-b");
        await placeQueuedCalls();
        expect(placed[1]?.said).toContain("You have 2 new alerts.");
        handled.add("handle-c");
        await placeQueuedCalls();
        expect(placed).toHaveLength(3);
        expect(placed[2]?.said).not.toContain("new alerts");
        expect(await summary()).toEqual([
          "a/1: busy",
          "a/2: busy",
          "a/3: completed",
          "b/2: completed",
          "c/3: completed",
        ]);
        const reports = await deliverFinishedHooks();
        for (const id of ["b", "c"]) {
          expect(
            reports.filter((report) => report.notificationId === id),
          ).toMatchObject([
            {
              result: {
                ok: true,
                notNeeded: expect.stringContaining("Not called"),
              },
              willRetry: false,
            },
          ]);
        }
      });

      it("gives an alert that joined the last attempt of an older one attempts of its own", async () => {
        await useScriptedProvider("busy", "busy", "busy", "answered");
        await notify("a");
        await placeQueuedCalls();
        await placeQueuedCalls();
        await notify("b");
        // Another worker already found the number busy with the job of "b".
        plugin.workers
          .find((entry) => entry.definition.id === "place-call")!
          .enqueued.pop();
        await placeQueuedCalls();
        expect(placed).toHaveLength(3);
        expect(await summary()).toEqual([
          "a/1: busy",
          "a/2: busy",
          "a/3: busy",
          "b/2: queued",
        ]);
        await placeQueuedCalls();
        expect(placed).toHaveLength(4);
        expect(placed[3]?.said).not.toContain("new alerts");
        expect((await summary()).at(-1)).toBe("b/2: completed");
        const reports = await deliverFinishedHooks();
        expect(
          reports.filter((report) => report.notificationId === "b"),
        ).toMatchObject([{ result: { ok: true } }]);
      });

      it("ends an alert that was part of three attempts, whoever led the call", async () => {
        await useScriptedProvider("busy", "busy", "busy");
        await notify("a");
        await notify("b");
        for (let round = 0; round < 5; round++) await placeQueuedCalls();
        expect(placed).toHaveLength(3);
        expect(await summary()).toEqual([
          "a/1: busy",
          "a/2: busy",
          "a/3: busy",
          "b/3: busy",
        ]);
      });

      it("does not fail a fresh alert because the one it waits behind became too old", async () => {
        await useScriptedProvider("busy", "answered");
        await notify("old");
        await age({ minutes: 14 });
        await notify("fresh");
        await placeQueuedCalls();
        await age({ minutes: 2 });
        await placeQueuedCalls();
        expect(placed).toHaveLength(2);
        expect(await summary()).toEqual([
          "fresh/2: completed",
          "old/1: busy",
          "old/2: failed",
        ]);
      });

      it("a call whose job was lost is queued again by the sweep", async () => {
        await useScriptedProvider();
        await notify("n");
        const worker = plugin.workers.find(
          (entry) => entry.definition.id === "place-call",
        )!;
        worker.enqueued.length = 0;
        await plugin.runJob({ id: "sweep-stuck-calls" });
        expect(worker.enqueued).toEqual([]);
        await age({ minutes: 3 });
        await plugin.runJob({ id: "sweep-stuck-calls" });
        await placeQueuedCalls();
        expect(await summary()).toEqual(["n/1: completed"]);
      });

      it("a delivery tried again queues the call it left waiting, and dials once", async () => {
        await useScriptedProvider();
        await notify("n");
        await notify("n");
        expect(await placeQueuedCalls()).toBe(2);
        expect(placed).toHaveLength(1);
      });
    });

    describe("what is known about the phone provider", () => {
      it("applies observations of several pods one after the other", async () => {
        const stores = [1, 2].map(() =>
          createProviderHealthStore({ db: testDb.db }),
        );
        await Promise.all(
          Array.from({ length: 10 }, (_, index) =>
            stores[index % 2]!.update({
              providerId: "p",
              change: (state) => ({
                state: {
                  ...state,
                  failedAlerts: [...state.failedAlerts, `n${index}`],
                },
                result: undefined,
              }),
            }),
          ),
        );
        const state = await stores[0]!.read({ providerId: "p" });
        expect(state.failedAlerts).toHaveLength(10);
      });

      it("checks again right after the settings are saved", async () => {
        await useScriptedProvider();
        const recheck = plugin.workers.find(
          (entry) => entry.definition.id === "recheck-phone-provider",
        )!;
        // Saving the settings and switching the provider each ask for one.
        expect(recheck.enqueued.length).toBeGreaterThanOrEqual(2);
      });

      it("remembers an unexplained failed call without opening for one number", async () => {
        await useScriptedProvider("failed", "failed", "failed");
        await notify("a");
        await placeQueuedCalls();
        const state = await createProviderHealthStore({ db: testDb.db }).read({
          providerId: "test-plugin.scripted",
        });
        expect(state.stage).toBeNull();
        expect(state.unknownAlerts).toEqual(["a"]);
      });
    });

    describe("the connection check of a provider", () => {
      const check = ({
        to,
        as = admin,
      }: {
        to?: string;
        as?: typeof admin;
      }) => ({
        procedure:
          plugin.routerAt<ReturnType<typeof createVoiceRouter>>()
            .testProviderConnection,
        input: { providerId: "test-plugin.scripted", to },
        as,
      });

      it("calls a number at most once per half minute, and keeps a record of it", async () => {
        await useScriptedProvider();
        testedNumbers.length = 0;
        expect(
          await callRouter(check({ to: "+49 151 2345-678" })),
        ).toMatchObject({
          ok: false,
        });
        const { rows } = await testDb.pool.query(
          "SELECT user_id, to_address, status, notification_id FROM call_records",
        );
        expect(rows).toEqual([
          {
            user_id: "admin",
            to_address: "+491512345678",
            status: "failed",
            notification_id: null,
          },
        ]);
        expect(
          await callRouterError(check({ to: "+491512345679" })),
        ).toMatchObject({ code: "TOO_MANY_REQUESTS" });
        expect(testedNumbers).toEqual(["+491512345678"]);
        await age({ minutes: 1 });
        await callRouter(check({ to: "+491512345679" }));
        expect(testedNumbers).toHaveLength(2);
      });

      it("refuses what is not a number, and checks without a number as often as asked", async () => {
        await useScriptedProvider();
        testedNumbers.length = 0;
        expect(await callRouterError(check({ to: "112" }))).toMatchObject({
          code: "BAD_REQUEST",
        });
        await callRouter(check({}));
        await callRouter(check({ to: " " }));
        expect(testedNumbers).toEqual(["", ""]);
        expect(await summary()).toEqual([]);
      });
    });

    describe("notification acknowledged by a key press", () => {
      it("pressing 1 acknowledges the notification through the direct-acknowledge path, exactly once", async () => {
        await useFakeProvider({ script: "1" });
        const result = await strategy!.send(
          sendContext({ notificationId: "n-1", ackActionId: "handle-1" }),
        );
        expect(result).toMatchObject({ ok: true });
        expect(await placeQueuedCalls()).toBe(1);

        const { rows } = await testDb.pool.query(
          "SELECT status, outcome, digits FROM call_records",
        );
        expect(rows).toEqual([
          { status: "completed", outcome: "acknowledge", digits: ["1"] },
        ]);
        expect(acknowledged).toHaveLength(1);
        expect(acknowledged[0]).toMatchObject({
          actionId: "handle-1",
          userId: "alice",
          strategyQualifiedId: "voice.voice",
        });
        expect(acknowledged[0]?.replayKey).toMatch(/^voice:n-/);
        expect(plugin.emittedHooks.at(-1)).toMatchObject({
          hook: "voice.call.finished",
        });
      });

      it("has the key press and the acknowledgement stored while the call is still up", async () => {
        await useScriptedProvider("answered");
        const during: unknown[] = [];
        afterKey = async () => {
          const { rows } = await testDb.pool.query(
            "SELECT status, outcome, digits, ack_resolved_at IS NOT NULL AS resolved FROM call_records",
          );
          during.push(...rows);
        };
        await notify("n-9");
        await placeQueuedCalls();
        expect(during).toEqual([
          {
            status: "answered",
            outcome: "acknowledge",
            digits: ["1"],
            resolved: true,
          },
        ]);
        expect(acknowledged).toHaveLength(1);
      });

      it("keeps an acknowledgement open until it was stored, and tries again", async () => {
        await useFakeProvider({ script: "1" });
        const resolvedAt = async (notificationId: string) => {
          const { rows } = await testDb.pool.query(
            "SELECT ack_resolved_at FROM call_records WHERE notification_id = $1",
            [notificationId],
          );
          return rows[0]?.ack_resolved_at;
        };

        ackFailures = 1;
        await strategy!.send(
          sendContext({ notificationId: "n-2", ackActionId: "handle-2" }),
        );
        await placeQueuedCalls();
        expect(acknowledged).toHaveLength(2);
        expect(acknowledged[0]?.replayKey).not.toBe(acknowledged[1]?.replayKey);
        expect(await resolvedAt("n-2")).not.toBeNull();

        ackFailures = 99;
        await strategy!.send(
          sendContext({ notificationId: "n-3", ackActionId: "handle-3" }),
        );
        await placeQueuedCalls().catch(() => {});
        expect(await resolvedAt("n-3")).toBeNull();
      });

      it("an escalate key, a decline card or an unanswered prompt acknowledges nothing", async () => {
        // Default flow: 1 acknowledges, 2 escalates (a terminal card), no answer hangs up.
        await useFakeProvider({ script: "2" });
        await strategy!.send(
          sendContext({ notificationId: "n-2", ackActionId: "handle-2" }),
        );
        await placeQueuedCalls();
        // A key the step does not know is told so and asked again, then the call hangs up (a blank script would keep the stored one).
        await useFakeProvider({ script: "x" });
        await strategy!.send(
          sendContext({ notificationId: "n-3", ackActionId: "handle-3" }),
        );
        await placeQueuedCalls();
        // An explicit Decline card: key 2 declines instead of escalating.
        const graph = defaultCallFlowGraph();
        await flows.create({
          input: {
            name: "With decline",
            graph: {
              ...graph,
              nodes: [
                ...graph.nodes.filter((node) => node.id !== "escalate"),
                {
                  id: "decline",
                  type: VOICE_NODE_TYPES.action,
                  action: "decline",
                  confirm: { en: "No problem." },
                },
              ],
              edges: graph.edges.map((edge) =>
                edge.from.nodeId === "alert" && edge.from.port === "2"
                  ? { ...edge, to: "decline" }
                  : edge,
              ),
            },
            isDefault: true,
          },
        });
        await useFakeProvider({ script: "2" });
        await strategy!.send(
          sendContext({ notificationId: "n-4", ackActionId: "handle-4" }),
        );
        await placeQueuedCalls();
        const { rows } = await testDb.pool.query(
          "SELECT outcome FROM call_records ORDER BY created_at",
        );
        expect(rows.map((row) => row.outcome)).toEqual([
          "escalate",
          "hangup",
          "decline",
        ]);
        expect(acknowledged).toEqual([]);
      });
    });

    describe("stuck call sweep", () => {
      const backdate = async ({
        callId,
        status,
        minutesAgo,
      }: {
        callId: string;
        status: string;
        minutesAgo: number;
      }) =>
        testDb.pool.query(
          `INSERT INTO call_records (call_id, user_id, provider_id, to_address, status, compiled_flow, interpreter_state, created_at, updated_at)
         VALUES ($1, 'alice', 'fake', '+4915123456789', $2, $3::jsonb, $4::jsonb, now() - ($5 || ' minutes')::interval, now() - ($5 || ' minutes')::interval)`,
          [
            callId,
            status,
            JSON.stringify({
              flowId: "f",
              locale: "en",
              messages: { invalidKey: "x", notUnderstood: "y" },
              entryNodeId: "h",
              nodes: [{ id: "h", type: "voice.hangup", routes: {} }],
            }),
            JSON.stringify({ status: "idle", visits: {}, composed: {} }),
            String(minutesAgo),
          ],
        );

      it("fails calls that never reported an end, and leaves fresh, finished and recent ones alone", async () => {
        const old = Math.ceil(STUCK_CALL_AFTER_MS / 60_000) + 5;
        await backdate({
          callId: "stuck-placing",
          status: "placing",
          minutesAgo: old,
        });
        await backdate({
          callId: "stuck-queued",
          status: "queued",
          minutesAgo: old,
        });
        await backdate({
          callId: "stuck-ringing",
          status: "ringing",
          minutesAgo: old,
        });
        await backdate({
          callId: "fresh-placing",
          status: "placing",
          minutesAgo: 2,
        });
        await backdate({
          callId: "old-completed",
          status: "completed",
          minutesAgo: old,
        });
        await backdate({ callId: "old-busy", status: "busy", minutesAgo: old });

        await plugin.runJob({ id: "sweep-stuck-calls" });

        const { rows } = await testDb.pool.query(
          "SELECT call_id, status, timeline FROM call_records ORDER BY call_id",
        );
        const byId = Object.fromEntries(rows.map((row) => [row.call_id, row]));
        for (const id of ["stuck-placing", "stuck-queued", "stuck-ringing"]) {
          expect(byId[id]?.status).toBe("failed");
          expect(byId[id]?.timeline.at(-1)).toMatchObject({
            status: "failed",
            detail: STUCK_CALL_REASON,
          });
        }
        expect(byId["fresh-placing"]?.status).toBe("placing");
        expect(byId["old-completed"]?.status).toBe("completed");
        expect(byId["old-busy"]?.status).toBe("busy");
        expect(
          plugin.emittedHooks.filter(
            (entry) => entry.hook === "voice.call.finished",
          ),
        ).toHaveLength(3);

        // A second sweep finds nothing left to fail.
        const before = plugin.emittedHooks.length;
        await plugin.runJob({ id: "sweep-stuck-calls" });
        expect(plugin.emittedHooks).toHaveLength(before);
      });
    });
  },
);
