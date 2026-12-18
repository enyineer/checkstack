/**
 * Integration test (real Postgres) for the voice platform: call flow storage
 * with the default-per-scope rule, the stuck-call sweep, and a notification
 * delivered through the `voice` strategy whose acknowledge key press resolves
 * the notification through the platform's direct-acknowledge path.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import {
  directAcknowledgeServiceRef,
  notificationStrategyExtensionPoint,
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
import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path, { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { coreHooks, coreServices, emitResourceLifecycle } from "@checkstack/backend-api";
import type { ConfigService } from "@checkstack/backend-api";
import {
  createHeadlessStorageService,
  storageSchema,
} from "@checkstack/storage-backend";
import { pluginMetadata as storageMetadata } from "@checkstack/storage-common";
import {
  Sha256Accumulator,
  bytesToStream,
  defineStorageAdapter,
  storageServiceRef,
  type StorageBackend,
} from "@checkstack/storage-backend-api";
import { Versioned } from "@checkstack/backend-api";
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
  voiceAccess,
  voiceResourceTypes,
  type FlowGraph,
} from "@checkstack/voice-common";
import voiceBackend from "./index";
import type { createVoiceRouter } from "./router";
import { FlowService } from "./flow-service";
import { createBuiltInFlowNodeTypeRegistry } from "./flow-nodes";
import * as schema from "./schema";
import { STUCK_CALL_AFTER_MS, STUCK_CALL_REASON } from "./sweep";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

const storageMigrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "storage-backend",
  "drizzle",
);

/**
 * The storage platform for the voice plugin to boot against: the REAL storage
 * service (object index in Postgres, streaming service, adapter registry) over
 * the platform's own local-folder adapter on a temporary directory. Nothing is
 * stubbed, so a voice bug in how it registers or uses namespaces surfaces here.
 */
/** The adapter id of the folder adapter below (qualified like every adapter id). */
const FOLDER_ADAPTER_ID = "voice-it.folder";

/**
 * A folder adapter on the REAL storage contract (`StorageBackend`): objects are
 * files, written through a hash verifier and renamed into place. The storage
 * PLATFORM (index, namespaces, streaming service, adapter registry and settings)
 * is the real one; only the byte store is this small adapter, because the
 * first-party local adapter is a plugin and a platform backend's tests must not
 * depend on another plugin's backend (dependency direction).
 */
function createFolderAdapter() {
  const fileOf = ({ root, namespace, sha256 }: { root: string; namespace: string; sha256: string }) =>
    path.join(root, namespace, sha256);
  const backendOf = ({ root }: { root: string }): StorageBackend => ({
    async put({ namespace, sha256, size, body }) {
      const accumulator = new Sha256Accumulator({ sha256, size });
      const chunks: Uint8Array[] = [];
      const reader = body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        accumulator.update({ chunk: value });
        chunks.push(value);
      }
      accumulator.assertMatches();
      const final = fileOf({ root, namespace, sha256 });
      await mkdir(path.dirname(final), { recursive: true });
      const temp = `${final}.${crypto.randomUUID()}.tmp`;
      await writeFile(temp, Buffer.concat(chunks));
      await rename(temp, final);
    },
    async get({ namespace, sha256 }) {
      const bytes = await readFile(fileOf({ root, namespace, sha256 })).catch(() => undefined);
      return bytes ? { stream: bytesToStream({ bytes }), size: bytes.byteLength } : undefined;
    },
    async head({ namespace, sha256 }) {
      const info = await stat(fileOf({ root, namespace, sha256 })).catch(() => undefined);
      return info ? { size: info.size } : undefined;
    },
    async delete({ namespace, sha256 }) {
      await unlink(fileOf({ root, namespace, sha256 })).catch(() => {});
    },
    async list({ namespace }) {
      const names = await readdir(path.join(root, namespace)).catch(() => [] as string[]);
      const items = await Promise.all(
        names
          .filter((name) => /^[0-9a-f]{64}$/.test(name))
          .map(async (sha256) => ({
            sha256,
            size: (await stat(fileOf({ root, namespace, sha256 }))).size,
          })),
      );
      return { items };
    },
  });
  return defineStorageAdapter({
    adapter: {
      id: FOLDER_ADAPTER_ID,
      label: "Folder (voice IT)",
      description: "Objects as files in a folder, on the real storage contract.",
      sizeClasses: ["small", "large"],
      capabilities: {
        maxObjectBytes: null,
        supportsMultipart: false,
        sharedAcrossPods: "yes",
        defaultFor: [],
      },
      requirements: [],
      pros: [],
      cons: [],
      config: new Versioned({
        version: 1,
        schema: z.object({ directory: z.string().max(500) }),
      }),
      connect: async ({ config }) => backendOf({ root: config.directory }),
    },
  });
}

async function createRealStorage() {
  const storageDb = await withTestDb({
    schema: storageSchema,
    migrationsFolder: storageMigrationsFolder,
  });
  const directory = await mkdtemp(join(tmpdir(), "voice-it-storage-"));
  // The platform config rows: both size classes on the local adapter, folder set.
  const rows = new Map<string, unknown>([
    ["selection", { small: FOLDER_ADAPTER_ID, large: FOLDER_ADAPTER_ID }],
    [`adapter.${FOLDER_ADAPTER_ID}`, { directory }],
  ]);
  const config: ConfigService = {
    async get({ id }) {
      return rows.get(id) as never;
    },
    async getRedacted({ id }) {
      return rows.get(id) as never;
    },
    async set({ id, data }) {
      rows.set(id, data);
    },
    async delete({ id }) {
      rows.delete(id);
    },
    async list() {
      return [...rows.keys()];
    },
  };
  const headless = createHeadlessStorageService({
    db: storageDb.db,
    config,
    adapters: [createFolderAdapter()],
    owner: { pluginId: "voice" },
  });
  return {
    storage: headless.storage,
    pluginId: storageMetadata.pluginId,
    async dispose() {
      await headless.close();
      await storageDb.dispose();
      await rm(directory, { recursive: true, force: true });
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
      endPorts: ["done"],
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
          provideService(coreServices.cacheManager, cacheStub),
          provideService(storageServiceRef, realStorage.storage),
          provideService(directAcknowledgeServiceRef, {
            acknowledge: async (args) => {
              acknowledged.push(args);
              return { status: "done", message: "Acknowledged" };
            },
          }),
        ],
        extensionPoints: [
          stubExtensionPoint(notificationStrategyExtensionPoint, {
            register: (registered: unknown) => {
              strategy = registered as typeof strategy;
            },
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
      await testDb.pool.query("TRUNCATE call_flows, call_records");
      acknowledged.length = 0;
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
          "missing",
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
        (await testDb.pool.query<{ n: number }>("SELECT count(*)::int AS n FROM call_flows"))
          .rows[0]!.n;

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
            payload: { resourceType: voiceResourceTypes.callFlow, ids: [created.id] },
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
            payload: { resourceType: voiceResourceTypes.callFlow, ids: [second.id] },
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
    }: {
      notificationId: string;
      ackActionId: string;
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
        },
        strategyConfig: { locale: "en" },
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

    describe("notification acknowledged by a key press", () => {
      it("pressing 1 acknowledges the notification through the direct-acknowledge path, exactly once", async () => {
        await useFakeProvider({ script: "1" });
        const result = await strategy!.send(
          sendContext({ notificationId: "n-1", ackActionId: "handle-1" }),
        );
        expect(result).toMatchObject({ success: true });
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

      it("a declined call or an unanswered prompt acknowledges nothing", async () => {
        await useFakeProvider({ script: "2" });
        await strategy!.send(
          sendContext({ notificationId: "n-2", ackActionId: "handle-2" }),
        );
        await placeQueuedCalls();
        // A key the step does not know ends an unanswered prompt as a timeout (a blank script would keep the stored one).
        await useFakeProvider({ script: "x" });
        await strategy!.send(
          sendContext({ notificationId: "n-3", ackActionId: "handle-3" }),
        );
        await placeQueuedCalls();
        const { rows } = await testDb.pool.query(
          "SELECT outcome FROM call_records ORDER BY created_at",
        );
        expect(rows.map((row) => row.outcome)).toEqual(["decline", "timeout"]);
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
              nodes: [
                { id: "h", type: "voice.hangup", routes: {}, endPorts: [] },
              ],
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
