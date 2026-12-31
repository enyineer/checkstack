/**
 * The connection budget. Managed Redis plans allow a few hundred connections or
 * fewer, for all pods together, so what one pod holds must not grow with the
 * number of plugins, queues or consumer groups.
 */
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import type { Queue } from "@checkstack/queue-api";
import { createMockLogger, waitFor } from "@checkstack/test-utils-backend";
import { BullMQPlugin } from "./plugin";
import { CONNECTIONS_PER_POD } from "./redis-connections";
import { deleteRedisKeys, itRedis, withRedis } from "./redis-test-support";

const QUEUES = 60;

describe.skipIf(!process.env.CHECKSTACK_IT)("Redis connections of a pod", () => {
  let keyPrefix: string;
  let queues: Queue<string>[];

  beforeEach(() => {
    keyPrefix = `it-conn-${crypto.randomUUID()}:`;
    queues = [];
  });
  afterEach(async () => {
    await Promise.all(queues.map((queue) => queue.stop()));
    await deleteRedisKeys({ start: keyPrefix });
  });

  /** The connections this process holds, found by who opened the most recent. */
  const connections = async () =>
    await withRedis(async (redis) => {
      const list = String(await redis.client("LIST"));
      return list.split("\n").filter((line) => line.length > 0).length - 1;
    });

  function pod({ concurrency = 5 }: { concurrency?: number } = {}) {
    const plugin = new BullMQPlugin({ namespace: "" });
    return (name: string) => {
      const queue = plugin.createQueue<string>({
        name,
        config: { ...itRedis(), db: 0, keyPrefix, concurrency },
        logger: createMockLogger(),
      });
      queues.push(queue);
      return queue;
    };
  }

  it("does not depend on the number of queues and consumer groups", async () => {
    const before = await connections();
    const open = pod();
    const received = new Map<string, number>();
    for (let index = 0; index < QUEUES; index++) {
      const queue = open(`q${index}`);
      for (const group of ["a", "b"]) {
        await queue.consume({
          consumer: async () => {
            const key = `${index}/${group}`;
            received.set(key, (received.get(key) ?? 0) + 1);
          },
          options: { consumerGroup: group },
        });
      }
    }
    // All of them really work, each group once per job, while idle and busy.
    for (const queue of queues) {
      await queue.enqueue({ data: "x" });
      await queue.enqueue({ data: "y", options: { startDelay: 1 } });
    }
    await waitFor({
      check: () => [...received.values()].reduce((a, b) => a + b, 0) >= QUEUES * 4,
      timeoutMs: 30_000,
    });
    expect((await connections()) - before).toBeLessThanOrEqual(CONNECTIONS_PER_POD);
    expect([...received.values()].every((count) => count === 2)).toBe(true);
    expect(received.size).toBe(QUEUES * 2);
    expect(CONNECTIONS_PER_POD).toBe(3);
  }, 60_000);

  it("a busy pod leaves the work to an idle one", async () => {
    // Both read the same markers; the busy one must not keep them.
    const done: string[] = [];
    let release = () => {};
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const [busy, idle] = [pod({ concurrency: 1 })("q"), pod({ concurrency: 1 })("q")];
    let first: string | undefined;
    for (const [name, queue] of Object.entries({ busy, idle })) {
      await queue.consume({
        consumer: async () => {
          if (first === undefined) {
            first = name;
            await blocked;
            return;
          }
          done.push(name);
        },
        options: { consumerGroup: "g" },
      });
    }
    await busy.enqueue({ data: "blocks one pod" });
    await waitFor({ check: () => first !== undefined });
    for (let index = 0; index < 20; index++) await idle.enqueue({ data: String(index) });
    await waitFor({ check: () => done.length === 20, timeoutMs: 20_000 });
    expect(done.every((name) => name !== first)).toBe(true);
    release();
  }, 60_000);

  it("names its data the same for every pod until Redis loses it", async () => {
    const [a, b] = [pod()("q"), pod()("other")];
    const id = await a.storageId?.();
    expect(id).toBeString();
    expect(await b.storageId?.()).toBe(id!);
    await deleteRedisKeys({ start: keyPrefix });
    const after = await b.storageId?.();
    expect(after).not.toBe(id);
    expect(await a.storageId?.()).toBe(after!);
  });

  it("a job reaches an idle worker at once", async () => {
    const open = pod();
    const others = Array.from({ length: 20 }, (_, index) => open(`other${index}`));
    for (const queue of others) {
      await queue.consume({ consumer: async () => {}, options: { consumerGroup: "g" } });
    }
    const queue = open("q");
    let arrived = 0;
    await queue.consume({
      consumer: async () => {
        arrived = performance.now();
      },
      options: { consumerGroup: "g" },
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
    const times: number[] = [];
    for (let index = 0; index < 15; index++) {
      arrived = 0;
      const start = performance.now();
      await queue.enqueue({ data: "x" });
      await waitFor({ check: () => arrived > 0, intervalMs: 2 });
      times.push(arrived - start);
    }
    // Not the seconds after which each of the two workers looks for itself. The
    // median, so one hiccup of the machine does not matter.
    const median = times.toSorted((a, b) => a - b)[7]!;
    expect(median).toBeLessThan(2500);
  }, 60_000);
});
