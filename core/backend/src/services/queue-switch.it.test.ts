/**
 * An administrator moves a running instance from the in-memory queue to Redis.
 * Nothing that waits may stay behind, and a queue handle taken before the
 * switch must reach the new backend. Real manager, real backends.
 */
import { afterAll, describe, expect, it } from "bun:test";
import { createMockLogger, isIntegrationEnabled } from "@checkstack/test-utils-backend";
import { InMemoryQueuePlugin } from "@checkstack/queue-memory-backend/src/plugin";
import { BullMQPlugin } from "@checkstack/queue-bullmq-backend/src/plugin";
import type { ConfigService } from "@checkstack/backend-api";
import { QueueManagerImpl } from "./queue-manager";
import { QueuePluginRegistryImpl } from "./queue-plugin-registry";
import { SkippedJobsRecorder } from "./skipped-jobs";

const redisUrl = new URL(process.env.CHECKSTACK_IT_REDIS_URL ?? "redis://localhost:6379");
const redis = { host: redisUrl.hostname, port: Number(redisUrl.port || 6379) };
const keyPrefix = `it-switch-${crypto.randomUUID().slice(0, 8)}:`;

function configService(): ConfigService {
  const store = new Map<string, unknown>();
  return {
    set: async ({ id, data }) => void store.set(id, data),
    get: async ({ id }) => store.get(id) as never,
    getMany: async () => new Map() as never,
    getRedacted: async () => {},
    delete: async ({ id }) => void store.delete(id),
    list: async () => [...store.keys()],
  };
}

describe.skipIf(!isIntegrationEnabled())("switching the queue from memory to Redis", () => {
  const registry = new QueuePluginRegistryImpl();
  const logger = createMockLogger();
  const manager = new QueueManagerImpl(
    registry,
    configService(),
    logger,
    new SkippedJobsRecorder({ store: { add: async () => {}, list: async () => [] }, logger }),
    { withXactLock: async ({ fn }) => fn() },
  );
  const names = ["before-consumed", "before-unconsumed"];

  afterAll(async () => {
    await manager.shutdown();
  });

  it("takes delayed jobs along and runs what an old handle enqueues afterwards", async () => {
    for (const plugin of [new InMemoryQueuePlugin(), new BullMQPlugin({ namespace: "" })]) {
      registry.register({ plugin, owner: { pluginId: "queue-test", firstParty: true } });
    }
    await manager.loadConfiguration();

    const ran: string[] = [];
    const consume = async (name: string) => {
      await manager.getQueue<string>(name).consume({
        consumer: async (job) => void ran.push(`${name}/${job.data}`),
        options: { consumerGroup: `${name}-worker` },
      });
    };
    const handles = names.map((name) => manager.getQueue<string>(name));
    await consume("before-consumed");
    for (const handle of handles) {
      await handle.enqueue({ data: "waiting", options: { jobId: "waiting", startDelay: 4 } });
    }

    const result = await manager.setActiveBackend({
      pluginId: "bullmq",
      config: { ...redis, db: 0, keyPrefix, concurrency: 5 },
    });
    expect(result.warnings).toEqual([]);
    expect(result.movedJobs).toBe(2);

    for (const handle of handles) {
      await handle.enqueue({ data: "later", options: { jobId: "later", startDelay: 4 } });
    }
    // Both are stored in Redis, not in this process.
    for (const handle of handles) {
      expect((await handle.getStats()).delayed).toBe(2);
    }

    await consume("before-unconsumed");
    const end = Date.now() + 20_000;
    while (ran.length < 4 && Date.now() < end) await Bun.sleep(100);
    expect(ran.toSorted()).toEqual([
      "before-consumed/later",
      "before-consumed/waiting",
      "before-unconsumed/later",
      "before-unconsumed/waiting",
    ]);
  }, 60_000);
});
