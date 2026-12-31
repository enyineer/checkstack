/**
 * The wiring of `queued` mode as a running instance has it: the worker the
 * plugin registers, the host's own `env.registerWorker` and queue manager, and
 * both queue backends (BullMQ on a real Redis, and the in-memory one). The
 * second event runs when the first run ends, also across a restart.
 *
 * Gated on CHECKSTACK_IT, like the other `*.it.test.ts` files here.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createPluginJobs } from "@checkstack/backend/src/plugin-manager/plugin-jobs";
import { QueueManagerImpl } from "@checkstack/backend/src/services/queue-manager";
import { QueuePluginRegistryImpl } from "@checkstack/backend/src/services/queue-plugin-registry";
import { SkippedJobsRecorder } from "@checkstack/backend/src/services/skipped-jobs";
import type { ConfigService } from "@checkstack/backend-api";
import { createAdvisoryLockService } from "@checkstack/backend-api/host";
import { SYSTEM_ACTOR, type Logger } from "@checkstack/common";
import { BullMQPlugin } from "@checkstack/queue-bullmq-backend/src/plugin";
import { deleteRedisKeys, itRedis } from "@checkstack/queue-bullmq-backend/src/redis-test-support";
import { InMemoryQueuePlugin } from "@checkstack/queue-memory-backend/src/plugin";
import { isIntegrationEnabled, waitFor, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import { createActionRegistry } from "../action-registry";
import { createAutomationStore } from "../automation-store";
import * as schema from "../schema";
import { createQueueDrainRequester, createQueueDrainWorker } from "./run-queue";
import { createRunStore } from "./run-state";
import { createRunStateStore } from "./run-state-store";
import { startStalledSweeper } from "./stalled-sweeper";
import { makeDispatchDeps, makeRecordingAction, testPlugin } from "./test-fixtures";
import { handleTriggerFiring } from "./trigger-subscriber";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "../..", "drizzle");
const AUTOMATION = "wired-automation";
const quiet: Logger = { debug() {}, info() {}, warn() {}, error() {} };

/** The settings table of the platform, shared by the instances before and after a restart. */
function sharedConfig(): ConfigService {
  const store = new Map<string, unknown>();
  return {
    set: async ({ id, data }) => void store.set(id, data),
    get: async ({ id }) => store.get(id) as never,
    getMany: async ({ entries }) =>
      new Map(
        entries.flatMap(({ id }) => (store.has(id) ? [[id, store.get(id)] as const] : [])),
      ) as never,
    getRedacted: async () => {},
    delete: async ({ id }) => void store.delete(id),
    list: async () => [...store.keys()],
  };
}

const BACKENDS = [
  { backend: "memory", create: () => new InMemoryQueuePlugin() },
  { backend: "bullmq", create: () => new BullMQPlugin({ namespace: "" }) },
] as const;

let testDb: TestDb<typeof schema>;

describe.skipIf(!isIntegrationEnabled()).each(BACKENDS)(
  "queued mode on the $backend queue",
  ({ backend, create }) => {
    let keyPrefix: string;
    let config: ConfigService;
    let stops: Array<() => Promise<void>>;

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
    });
    afterAll(async () => {
      await testDb?.dispose();
    });
    beforeEach(async () => {
      await testDb.db.delete(schema.automations);
      keyPrefix = `it-autoqueue-${crypto.randomUUID()}:`;
      config = sharedConfig();
      stops = [];
      await testDb.pool.query(
        `INSERT INTO automations (id, name, definition, run_as_application_id) VALUES ($1, 'Queued', $2, 'app-test')`,
        [
          AUTOMATION,
          JSON.stringify({
            name: "Queued",
            triggers: [{ event: "test.event" }],
            conditions: [],
            actions: [
              { wait_for_trigger: { event: "release.event" } },
              { action: "test.record", config: { value: "{{ trigger.payload.id }}" } },
            ],
            mode: "queued",
          }),
        ],
      );
    });
    afterEach(async () => {
      for (const stop of stops.splice(0)) await stop();
      if (backend === "bullmq") await deleteRedisKeys({ start: keyPrefix });
    });

    /** One instance, wired the way the plugin's `register` wires itself. */
    const boot = async () => {
      const record = makeRecordingAction();
      const actions = createActionRegistry();
      actions.register(record.definition, testPlugin);

      const registry = new QueuePluginRegistryImpl();
      registry.register({ plugin: create(), owner: { pluginId: `queue-${backend}`, firstParty: true } });
      const manager = new QueueManagerImpl(
        registry,
        config,
        quiet,
        new SkippedJobsRecorder({
          store: { add: async () => {}, list: async () => [] },
          logger: quiet,
        }),
        { withXactLock: async ({ fn }) => fn() },
      );
      await manager.loadConfiguration();
      if (backend === "bullmq") {
        await manager.setActiveBackend({
          pluginId: "bullmq",
          config: { ...itRedis(), db: 0, keyPrefix, concurrency: 5 },
        });
      }

      const { db } = testDb.openPool({ max: 4 });
      const { deps } = makeDispatchDeps({ actions });
      const requestQueueDrain = createQueueDrainRequester({
        queueManager: manager,
        runStore: () => deps.runStore,
        logger: quiet,
      });
      deps.requestQueueDrain = requestQueueDrain;
      deps.runStore = createRunStore(db, quiet, undefined, ({ automationId, status }) => {
        if (status !== "pending" && status !== "running" && status !== "waiting") {
          void requestQueueDrain({ automationId });
        }
      });
      deps.runStateStore = createRunStateStore(db);
      const locks = createAdvisoryLockService(testDb.openPool({ max: 4 }).pool);
      deps.withConcurrencyLock = (key, fn) => locks.withXactLock({ key, fn });

      const automationStore = createAutomationStore(db, quiet);
      const jobs = createPluginJobs({
        pluginId: "automation",
        queueManager: manager,
        getLogger: async () => quiet,
      });
      jobs.registerWorker(createQueueDrainWorker({ deps, automationStore }));

      const trigger = (event: string, payload: Record<string, unknown>) =>
        handleTriggerFiring({
          deps,
          automationStore,
          qualifiedEventId: event,
          triggerPayload: payload,
          actor: SYSTEM_ACTOR,
          contextKey: null,
        });
      let stopped = false;
      const stop = async () => {
        if (stopped) return;
        stopped = true;
        await jobs.deactivate({ reason: "upgrade" });
        await manager.shutdown();
      };
      stops.push(stop);
      return {
        start: () => jobs.activate(),
        stop,
        fire: (id: string) => trigger("test.event", { id }),
        /** End the run that waits for its release. */
        release: () => trigger("release.event", {}),
        sweep: async () => {
          const sweeper = startStalledSweeper({
            deps,
            automationStore,
            logger: quiet,
            intervalMs: 3_600_000,
          });
          await sweeper.sweep();
          await sweeper.stopAndWait();
        },
        executed: () => record.calls.map((call) => call.value),
      };
    };

    const statuses = async () => {
      const rows = await testDb.db
        .select()
        .from(schema.automationRuns)
        .orderBy(schema.automationRuns.startedAt);
      return Object.fromEntries(rows.map((row) => [String(row.triggerPayload.id), row.status]));
    };
    const until = (expected: Record<string, string>) =>
      waitFor({
        check: async () => Bun.deepEquals(await statuses(), expected),
        description: JSON.stringify(expected),
      });

    it("runs the second event when the first run ends", async () => {
      const instance = await boot();
      await instance.start();
      await instance.fire("1");
      await instance.fire("2");
      expect(await statuses()).toEqual({ "1": "waiting", "2": "pending" });

      await instance.release();
      await until({ "1": "success", "2": "waiting" });
      await instance.release();
      await until({ "1": "success", "2": "success" });
      expect(instance.executed()).toEqual(["1", "2"]);
    }, 60_000);

    it("starts the waiting run after a restart between the two", async () => {
      // This instance never consumes: it goes down with the next start due.
      const before = await boot();
      await before.fire("1");
      await before.fire("2");
      await before.release();
      expect(await statuses()).toEqual({ "1": "success", "2": "pending" });
      await before.stop();

      const after = await boot();
      await after.start();
      // Redis keeps the job; the in-memory queue lost it, the sweeper asks again.
      if (backend === "memory") await after.sweep();
      await until({ "1": "success", "2": "waiting" });
      await after.release();
      expect(await statuses()).toEqual({ "1": "success", "2": "success" });
      expect(after.executed()).toEqual(["2"]);
    }, 60_000);
  },
);
