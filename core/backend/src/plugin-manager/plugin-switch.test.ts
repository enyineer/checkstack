import { describe, expect, it } from "bun:test";
import { defineHook } from "@checkstack/common";
import type { QueueJob, QueueManager } from "@checkstack/queue-api";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { z } from "zod";
import { EventBus } from "../services/event-bus";
import { groupByBundle } from "../services/plugin-installers/runtime-plugin-files";
import { installChangeOf } from "../services/plugin-manager-orchestrator";
import { PluginHttpHandlers } from "./plugin-http-handlers";

const handler = async () => new Response();

describe("PluginHttpHandlers", () => {
  it("gives a path one owner, and frees it when the plugin leaves", () => {
    const handlers = new PluginHttpHandlers();
    handlers.add({ path: "/api/acme/hook", handler, owner: "acme" });
    expect(() =>
      handlers.add({ path: "/api/acme/hook", handler, owner: "other" }),
    ).toThrow("already served by plugin 'acme', so plugin 'other' cannot serve it too");
    handlers.removeByOwner({ owner: "acme" });
    expect(handlers.size).toBe(0);
    // The next version mounts it again.
    handlers.add({ path: "/api/acme/hook", handler, owner: "acme" });
  });
});

/** A queue that keeps the jobs of a shared group while nobody consumes it. */
function createHoldingQueueManager() {
  type Consumer = (job: QueueJob<unknown>) => Promise<void>;
  const queues = new Map<string, Map<string, { consumer?: Consumer; waiting: unknown[] }>>();
  const queue = (name: string) => {
    const groups = queues.get(name) ?? new Map();
    queues.set(name, groups);
    const run = async (group: { consumer?: Consumer; waiting: unknown[] }) => {
      while (group.consumer && group.waiting.length > 0) {
        const now = new Date();
        const data = group.waiting.shift();
        await group.consumer({ id: "j", data, timestamp: now, dueAt: now });
      }
    };
    return {
      enqueue: async ({ data }: { data: unknown }) => {
        for (const group of groups.values()) {
          group.waiting.push(data);
          await run(group);
        }
        return "j";
      },
      consume: async ({
        consumer,
        options,
      }: {
        consumer: Consumer;
        options: { consumerGroup: string };
      }) => {
        const group = groups.get(options.consumerGroup) ?? { waiting: [] };
        group.consumer = consumer;
        groups.set(options.consumerGroup, group);
        await run(group);
        return {
          close: async ({ deleteGroup = false }: { deleteGroup?: boolean } = {}) => {
            group.consumer = undefined;
            if (deleteGroup) groups.delete(options.consumerGroup);
          },
        };
      },
    };
  };
  return { getQueue: queue, labelJobs: () => {}, groupsOf: (name: string) => [...(queues.get(name)?.keys() ?? [])] };
}

describe("events during a switch", () => {
  const hook = defineHook({ plugin: { pluginId: "acme" }, id: "thing.changed", payload: z.object({ n: z.number() }) });
  const listen = ({ bus, heard }: { bus: EventBus; heard: number[] }) =>
    bus.subscribe({
      pluginId: "acme",
      hook,
      listener: async ({ n }) => void heard.push(n),
      options: { mode: "work-queue", workerGroup: "react", staleAfterSeconds: "never" },
    });

  it("wait for the new version, also when they are emitted in between", async () => {
    const queues = createHoldingQueueManager();
    const bus = new EventBus(queues as unknown as QueueManager, createMockLogger());
    const oldVersion: number[] = [];
    const newVersion: number[] = [];
    const stop = await listen({ bus, heard: oldVersion });
    await bus.emit({ hook, payload: { n: 1 } });
    await stop({ deleteGroup: false });
    // Nobody listens in this process right now.
    await bus.emit({ hook, payload: { n: 2 } });
    await listen({ bus, heard: newVersion });
    expect(oldVersion).toEqual([1]);
    expect(newVersion).toEqual([2]);
  });

  it("are dropped once the plugin is uninstalled", async () => {
    const queues = createHoldingQueueManager();
    const bus = new EventBus(queues as unknown as QueueManager, createMockLogger());
    const heard: number[] = [];
    const stop = await listen({ bus, heard: [] });
    await stop({ deleteGroup: true });
    expect(queues.groupsOf(hook.queueId)).toEqual([]);
    await bus.emit({ hook, payload: { n: 1 } });
    await listen({ bus, heard });
    expect(heard).toEqual([]);
  });
});

describe("installChangeOf", () => {
  it.each([
    [undefined, "1.0.0", "install"],
    ["1.0.0", "1.0.0", "reinstall"],
    ["1.0.0", "1.1.0", "upgrade"],
    ["1.10.0", "1.9.0", "downgrade"],
    ["1.0.0", "1.0.0-rc.1", "downgrade"],
  ] as const)("%s -> %s is %s", (installed, incoming, change) => {
    expect(installChangeOf({ installed, incoming })).toBe(change);
  });
});

describe("groupByBundle", () => {
  it("keeps the packages of a bundle together", () => {
    const row = (name: string, bundleId: string | null) => ({ name, bundleId });
    expect(
      groupByBundle([row("a-backend", "1"), row("solo", null), row("a-common", "1")]).map(
        (group) => group.map(({ name }) => name),
      ),
    ).toEqual([["a-backend", "a-common"], ["solo"]]);
  });
});
