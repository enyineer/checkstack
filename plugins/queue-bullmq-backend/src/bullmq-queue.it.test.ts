/**
 * What only the BullMQ backend has to prove, on top of the shared contract
 * (`contract.it.test.ts`): dead pods, a Redis that goes away, interrupted
 * routing, instance namespaces and bounded memory. Real Redis, `CHECKSTACK_IT=1`.
 */
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import type { Queue, QueueJob } from "@checkstack/queue-api";
import { createMockLogger, waitFor } from "@checkstack/test-utils-backend";
import net from "node:net";
import path from "node:path";
import type { Queue as BullQueue } from "bullmq";
import { INBOX_JOB_NAME } from "./keys";
import { BullMQPlugin } from "./plugin";
import {
  deleteRedisKeys,
  itRedis,
  redisKeys,
  withRedis,
} from "./redis-test-support";
import type { BullMQTimings } from "./timings";

/** Short enough to watch a lease or a lock run out. */
const FAST: Partial<BullMQTimings> = {
  heartbeatMs: 200,
  instanceLeaseMs: 1000,
  stalledIntervalMs: 300,
  lockDurationMs: 1000,
  backlogSettleMs: 100,
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A TCP proxy in front of Redis that a test can cut and restore. */
async function startProxy() {
  const target = itRedis();
  const sockets = new Set<net.Socket>();
  const connect = (client: net.Socket) => {
    const upstream = net.connect(target.port, target.host);
    for (const socket of [client, upstream]) {
      sockets.add(socket);
      socket.on("error", () => {});
      socket.on("close", () => {
        sockets.delete(socket);
        client.destroy();
        upstream.destroy();
      });
    }
    client.pipe(upstream);
    upstream.pipe(client);
  };
  let server: net.Server | undefined;
  let port = 0;
  const up = async () => {
    if (server) return;
    const next = net.createServer(connect);
    await new Promise<void>((resolve) => next.listen(port, "127.0.0.1", resolve));
    const address = next.address();
    if (address && typeof address === "object") port = address.port;
    server = next;
  };
  const down = async () => {
    const closing = server;
    server = undefined;
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) =>
      closing ? closing.close(() => resolve()) : resolve(),
    );
  };
  await up();
  return { host: "127.0.0.1", port, up, down };
}

describe.skipIf(!process.env.CHECKSTACK_IT)("BullMQQueue (real Redis)", () => {
  let keyPrefix: string;
  let queues: Queue<string>[];

  beforeEach(() => {
    keyPrefix = `it-bull-${crypto.randomUUID()}:`;
    queues = [];
  });
  afterEach(async () => {
    await Promise.all(queues.map((queue) => queue.stop()));
    await deleteRedisKeys({ start: keyPrefix });
  });

  function open({
    name = "work",
    namespace = "",
    timings = FAST,
    redis = itRedis(),
  }: {
    name?: string;
    namespace?: string;
    timings?: Partial<BullMQTimings>;
    redis?: { host: string; port: number; password?: string };
  } = {}) {
    const queue = new BullMQPlugin({ namespace, timings }).createQueue<string>({
      name,
      config: { ...redis, db: 0, keyPrefix, concurrency: 5 },
      logger: createMockLogger(),
    });
    queues.push(queue);
    return queue;
  }

  async function collect({
    queue,
    group,
    lifetime = "shared",
  }: {
    queue: Queue<string>;
    group: string;
    lifetime?: "shared" | "instance";
  }) {
    const jobs: QueueJob<string>[] = [];
    await queue.consume({
      consumer: async (job) => {
        jobs.push(job);
      },
      options: { consumerGroup: group, groupLifetime: lifetime },
    });
    return { data: () => jobs.map((job) => job.data) };
  }

  const groupKeys = (group: string) =>
    redisKeys({ start: `${keyPrefix}:work:group:${group}:` });

  /**
   * Start a pod in its own process and kill it without any warning, while it
   * runs a job and its broadcast group holds a copy.
   */
  async function runPodAndKillIt() {
    const redis = itRedis();
    const pod = Bun.spawn({
      cmd: ["bun", path.join(import.meta.dir, "pod-process.ts")],
      env: {
        ...process.env,
        POD_CONFIG: JSON.stringify({
          config: { ...redis, db: 0, keyPrefix, concurrency: 5 },
          timings: FAST,
        }),
      },
      stdout: "pipe",
      stderr: "inherit",
    });
    const reader = pod.stdout.getReader();
    const { value } = await reader.read();
    expect(new TextDecoder().decode(value)).toContain("running");
    await waitFor({ check: async () => (await groupKeys("dead-pod")).length > 0 });
    pod.kill("SIGKILL");
    await pod.exited;
  }

  it("a killed pod loses its broadcast group, but none of its work", async () => {
    const producer = open();
    const survivor = await collect({ queue: producer, group: "other" });
    // The process consumes "work" (and hangs in the job) and an instance group.
    const killed = runPodAndKillIt();
    await waitFor({
      check: async () => (await producer.getStats()).consumerGroups === 3,
    });
    await producer.enqueue({ data: "was running" });
    await killed;
    await producer.enqueue({ data: "while dead" });
    await waitFor({ check: () => survivor.data().length === 2 });

    const heir = await collect({ queue: open(), group: "work" });
    await waitFor({ check: () => heir.data().length === 2 });
    expect(heir.data().toSorted()).toEqual(["was running", "while dead"]);

    await waitFor({
      check: async () => (await producer.getStats()).consumerGroups === 2,
    });
    await waitFor({ check: async () => (await groupKeys("dead-pod")).length === 0 });
  }, 30_000);

  it("a shared group without consumers is forgotten after its lease", async () => {
    const timings = { ...FAST, sharedLeaseMs: 1000, settledAfterMs: 0 };
    const old = open({ timings });
    await collect({ queue: old, group: "renamed" });
    await old.stop();
    const queue = open({ timings });
    const { data } = await collect({ queue, group: "work" });
    await queue.enqueue({ data: "x" });
    await waitFor({ check: () => data().length === 1 });
    await waitFor({ check: async () => (await groupKeys("renamed")).length === 0 });
    expect((await queue.getStats()).consumerGroups).toBe(1);
  }, 30_000);

  it("an interrupted hand-over is finished without a second delivery", async () => {
    const queue = open();
    const a = await collect({ queue, group: "a" });
    const b = await collect({ queue, group: "b" });
    // Group b's queue refuses writes: a gets its copy, b does not.
    const blocked = `${keyPrefix}:work:group:b:id`;
    await withRedis((redis) => redis.set(blocked, "not a counter"));
    await queue.enqueue({ data: "x" });
    await waitFor({ check: () => a.data().length === 1 });
    await sleep(1500);
    expect(b.data()).toEqual([]);
    expect((await queue.getStats()).failed).toBe(0);
    await withRedis((redis) => redis.del(blocked));
    await waitFor({ check: () => b.data().length === 1 });
    await sleep(500);
    expect([a.data(), b.data()]).toEqual([["x"], ["x"]]);
  }, 30_000);

  it("survives a Redis outage without a restart", async () => {
    const proxy = await startProxy();
    try {
      const queue = open({ redis: proxy });
      const { data } = await collect({ queue, group: "work" });
      await queue.enqueue({ data: "before" });
      await waitFor({ check: () => data().length === 1 });

      await proxy.down();
      const start = Date.now();
      await expect(queue.enqueue({ data: "during" })).rejects.toThrow();
      expect(Date.now() - start).toBeLessThan(10_000);
      // Once it has been down for long enough, nobody waits anymore.
      await sleep(5500);
      const again = Date.now();
      await expect(queue.enqueue({ data: "during" })).rejects.toThrow();
      // Far below the five seconds the first caller waited.
      expect(Date.now() - again).toBeLessThan(2500);

      await proxy.up();
      await waitFor({
        check: async () => {
          await queue.enqueue({ data: "after" });
          return true;
        },
      });
      await waitFor({ check: () => data().includes("after"), timeoutMs: 30_000 });
      expect(data()).not.toContain("during");
    } finally {
      await proxy.up();
      await queues.pop()?.stop();
      await proxy.down();
    }
  }, 90_000);

  it("stops while Redis is unreachable", async () => {
    const proxy = await startProxy();
    const queue = open({ redis: proxy });
    queues.pop();
    const { data } = await collect({ queue, group: "work" });
    await collect({ queue, group: "watch", lifetime: "instance" });
    await queue.enqueue({ data: "x" });
    await waitFor({ check: () => data().length === 1 });
    await proxy.down();
    const start = Date.now();
    await queue.stop();
    expect(Date.now() - start).toBeLessThan(25_000);
  }, 60_000);

  it("a consumer registered while Redis is down starts when it is back", async () => {
    const proxy = await startProxy();
    await proxy.down();
    try {
      const queue = open({ redis: proxy });
      const { data } = await collect({ queue, group: "work" });
      await proxy.up();
      await waitFor({
        check: async () => (await queue.getStats()).consumerGroups === 1,
        timeoutMs: 20_000,
      });
      await queue.enqueue({ data: "x" });
      await waitFor({ check: () => data().length === 1 });
    } finally {
      await queues.pop()?.stop();
      await proxy.down();
    }
  }, 60_000);

  it("reports an unreachable Redis as a failed connection test", async () => {
    const outcome = await open({
      redis: { host: "127.0.0.1", port: 1 },
    }).testConnection();
    expect(outcome.ok).toBe(false);
    expect(outcome.message).toContain("127.0.0.1:1");
    expect(outcome.details).toContain("ECONNREFUSED");
  }, 20_000);

  it("instances with different namespaces share nothing", async () => {
    const main = open();
    const preview = open({ namespace: "preview" });
    const a = await collect({ queue: main, group: "g" });
    const b = await collect({ queue: preview, group: "g" });
    await main.enqueue({ data: "main" });
    await preview.enqueue({ data: "preview" });
    await waitFor({ check: () => a.data().length > 0 && b.data().length > 0 });
    await sleep(300);
    expect([a.data(), b.data()]).toEqual([["main"], ["preview"]]);
  }, 20_000);

  it("keeps nothing of a finished job in the inbox, and caps the history", async () => {
    const queue = open();
    const { data } = await collect({ queue, group: "g" });
    await Promise.all(
      Array.from({ length: 1200 }, (_, index) =>
        queue.enqueue({ data: String(index), options: { jobId: `job:${index}` } }),
      ),
    );
    await waitFor({ check: () => data().length === 1200, timeoutMs: 30_000 });
    await waitFor({
      check: async () => {
        const stats = await queue.getStats();
        return stats.pending === 0 && stats.processing === 0;
      },
    });
    const keys = await redisKeys({ start: keyPrefix });
    const inbox = keys.filter((key) => !key.includes(":group:"));
    expect(inbox.length).toBeLessThan(12);
    expect(keys.filter((key) => key.includes(":de:"))).toEqual([]);
    const history = keys.filter((key) => key.includes(":group:g:d-"));
    expect(history.length).toBeLessThanOrEqual(1000);
  }, 60_000);

  it("moves a schedule saved without a time zone to UTC", async () => {
    const queue = open();
    const options = { jobId: "daily", cronPattern: "0 3 * * *" };
    await queue.scheduleRecurring({ data: "tick", options });
    // As an older release wrote it.
    const { inbox } = queue as unknown as { inbox: BullQueue };
    await inbox.removeJobScheduler("daily");
    const scheduler = { pattern: options.cronPattern };
    await inbox.upsertJobScheduler("daily", scheduler, {
      name: INBOX_JOB_NAME,
      data: "tick",
    });
    expect(
      (await queue.getRecurringJobDetails({ jobId: "daily" }))?.timezone,
    ).toBeUndefined();

    await queue.scheduleRecurring({ data: "tick", options });

    expect(
      (await queue.getRecurringJobDetails({ jobId: "daily" }))?.timezone,
    ).toBe("UTC");
  }, 20_000);

  describe("housekeeping", () => {
    const timings: Partial<BullMQTimings> = {
      ...FAST,
      housekeepingDelayMs: 100,
      housekeepingIntervalMs: 200,
      settledAfterMs: 300,
      unusedQueueMs: 1500,
    };

    it("deletes a queue nobody opens anymore, and only that", async () => {
      const gone = open({ name: "gone", timings });
      await collect({ queue: gone, group: "g" });
      await gone.scheduleRecurring({
        data: "x",
        options: { jobId: "s", intervalSeconds: 3600, startDelay: 3600 },
      });
      const preview = open({ name: "gone", namespace: "preview", timings: FAST });
      await preview.enqueue({ data: "x" });
      await gone.stop();

      const queue = open({ timings });
      await queue.enqueue({ data: "kept", options: { startDelay: 3600 } });
      const goneKeys = () => redisKeys({ start: `${keyPrefix}:gone:` });
      expect((await goneKeys()).length).toBeGreaterThan(0);
      await sleep(700);
      // Not opened by this pod, but not unused for long enough yet either.
      expect((await goneKeys()).length).toBeGreaterThan(0);
      await waitFor({ check: async () => (await goneKeys()).length === 0 });
      expect((await queue.getStats()).delayed).toBe(1);
      expect((await preview.getStats()).pending).toBe(1);
    }, 30_000);
  });
});
