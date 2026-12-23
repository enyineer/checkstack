import { z } from "zod";
import { describe, it, expect, beforeEach } from "bun:test";
import { EventBus, bindHookListener } from "./event-bus";
import {
  isUnrecoverableJobError,
  type ConsumeOptions,
  type QueueManager,
} from "@checkstack/queue-api";
import type { HookSubscribeOptions } from "@checkstack/backend-api";
import type { Logger, Hook } from "@checkstack/common";
import { SYSTEM_ACTOR, defineHook } from "@checkstack/common";
import {
  createMockLogger,
  createMockQueueManager,
} from "@checkstack/test-utils-backend";

/** An event bus whose queue always fails to enqueue, with one listener subscribed. */
async function failingBus({ bestEffort }: { bestEffort: boolean }) {
  const queueManager = createMockQueueManager();
  const realGetQueue = queueManager.getQueue.bind(queueManager);
  queueManager.getQueue = ((name: string) => ({
    ...realGetQueue(name),
    enqueue: async () => {
      throw new Error("queue down");
    },
  })) as typeof queueManager.getQueue;
  const logger = createMockLogger();
  const bus = new EventBus(queueManager, logger);
  const hook = defineHook({
    plugin: { pluginId: "test" },
    id: "best.effort",
    payload: z.object({ value: z.number() }),
    bestEffort,
  });
  await bus.subscribe({
    pluginId: "test-plugin",
    hook,
    listener: async () => {},
    options: { mode: "broadcast" },
  });
  return { bus, hook, logger };
}

describe("EventBus", () => {
  let eventBus: EventBus;
  let mockQueueManager: QueueManager;
  let mockLogger: Logger;

  beforeEach(() => {
    mockQueueManager = createMockQueueManager();
    mockLogger = createMockLogger();
    eventBus = new EventBus(mockQueueManager, mockLogger);
  });

  it("tells the emitter about a payload no listener would accept", async () => {
    const hook = defineHook({
      plugin: { pluginId: "test" },
      id: "thing.created",
      payload: z.object({ id: z.string().max(3), at: z.coerce.date().default(new Date(0)) }),
    });
    await expect(
      eventBus.emit({ hook, payload: { id: "too long", at: new Date() } }),
    ).rejects.toThrow(/Hook 'test\.thing\.created'.*id: .*\[CSP316\]/);
    // A default and a coerced date are read again on delivery: that is fine.
    await eventBus.emit({ hook, payload: { id: "ok", at: new Date() } });
  });

  it("does not compile a hook whose payload becomes another type", () => {
    defineHook({
      plugin: { pluginId: "test" },
      id: "thing.counted",
      // @ts-expect-error -- the output (a number) is not a valid input (a string)
      payload: z.object({ count: z.string().transform(Number) }),
    });
  });

  describe("Events that waited", () => {
    const hook = defineHook({ plugin: { pluginId: "test" }, id: "thing.happened", payload: z.object({ n: z.number() }) });
    const twoHoursAgo = new Date(Date.now() - 2 * 3_600_000);

    async function listen() {
      const skipped: string[] = [];
      mockQueueManager.recordSkippedJob = ({ consumerGroup }) => void skipped.push(consumerGroup);
      const told: Array<string | undefined> = [];
      const cleaned: number[] = [];
      await eventBus.subscribe({
        pluginId: "p",
        hook,
        listener: async (_payload, meta) => void told.push(meta?.occurredAt),
        options: { mode: "work-queue", workerGroup: "tell", staleAfterSeconds: 3600 },
      });
      await eventBus.subscribe({
        pluginId: "p",
        hook,
        listener: async ({ n }) => void cleaned.push(n),
        options: { mode: "work-queue", workerGroup: "clean", staleAfterSeconds: "never" },
      });
      return { skipped, told, cleaned };
    }

    it("skips an old event for the listener that acts on fresh ones only, and counts it", async () => {
      const { skipped, told, cleaned } = await listen();
      await eventBus.emit({ hook, payload: { n: 1 }, occurredAt: twoHoursAgo });
      expect(told).toEqual([]);
      expect(cleaned).toEqual([1]);
      expect(skipped).toEqual(["p.tell"]);
      await eventBus.emit({ hook, payload: { n: 2 } });
      expect(told).toHaveLength(1);
      expect(Date.now() - new Date(told[0]!).getTime()).toBeLessThan(60_000);
    });

    it("counts an event a listener itself found too old", async () => {
      const { skipped } = await listen();
      await eventBus.subscribe({
        pluginId: "p",
        hook,
        listener: async () => "stale" as const,
        options: { mode: "work-queue", workerGroup: "self", staleAfterSeconds: "never" },
      });
      await eventBus.emit({ hook, payload: { n: 1 } });
      expect(skipped).toEqual(["p.self"]);
    });
  });

  describe("Renamed hooks (legacyIds)", () => {
    it("keeps draining deliveries queued under a retired hook id", async () => {
      const hook = defineHook({
        plugin: { pluginId: "test" },
        id: "thing.deleted",
        payload: z.object({ id: z.string() }),
        legacyIds: ["test.thing.removed"],
      });
      const seen: string[] = [];
      await eventBus.subscribe({
        pluginId: "test-plugin",
        hook,
        listener: async ({ id }) => {
          seen.push(id);
        },
        options: { mode: "work-queue", workerGroup: "thing-cleanup", staleAfterSeconds: "never" },
      });

      // A delivery enqueued under the OLD id before the upgrade.
      await mockQueueManager
        .getQueue<{ id: string }>("test.thing.removed")
        .enqueue({ data: { id: "old" } });
      // A delivery under the new id.
      await eventBus.emit({ hook, payload: { id: "new" } });
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(seen.toSorted()).toEqual(["new", "old"]);
    });
  });

  describe("Pinned queue name", () => {
    it("emits a renamed hook onto its ORIGINAL queue so old pods and queued work still see it", async () => {
      const hook = defineHook({
        plugin: { pluginId: "test" },
        id: "thing.deleted",
        payload: z.object({ id: z.string() }),
        legacyIds: ["test.thing.removed"],
      });
      expect(hook.queueId).toBe("test.thing.removed");
      const seenOnOldQueue: string[] = [];
      await mockQueueManager.getQueue<{ id: string }>("test.thing.removed").consume({
        consumer: async (job) => {
          seenOnOldQueue.push(JSON.stringify(job.data));
        },
        options: { consumerGroup: "legacy-pod", maxRetries: 0 },
      });
      await eventBus.subscribe({
        pluginId: "test-plugin",
        hook,
        listener: async () => {},
        options: { mode: "work-queue", workerGroup: "thing-cleanup", staleAfterSeconds: "never" },
      });
      await eventBus.emit({ hook, payload: { id: "x" } });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(seenOnOldQueue).toHaveLength(1);
    });
  });

  describe("Validation", () => {
    it("should require workerGroup for work-queue mode", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "hook", payload: z.custom<{ test: string }>() });

      await expect(
        eventBus.subscribe(
          {
            pluginId: "test-plugin",
            hook: testHook,
            listener: async () => {},
            options: { mode: "work-queue" } as any,
          }, // Missing workerGroup
        ),
      ).rejects.toThrow("workerGroup is required when mode is 'work-queue'");
    });

    it("should detect duplicate workerGroups in same plugin", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "hook", payload: z.custom<{ test: string }>() });

      // First subscription: OK
      await eventBus.subscribe({
        pluginId: "test-plugin",
        hook: testHook,
        listener: async () => {},
        options: {
          mode: "work-queue",
          workerGroup: "sync", staleAfterSeconds: "never",
        },
      });

      // Second subscription with same workerGroup: ERROR
      await expect(
        eventBus.subscribe({
          pluginId: "test-plugin",
          hook: testHook,
          listener: async () => {},
          options: {
            mode: "work-queue",
            workerGroup: "sync", staleAfterSeconds: "never",
          },
        }),
      ).rejects.toThrow("Duplicate workerGroup 'sync' detected");
    });

    it("should allow same workerGroup name in different plugins", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "hook", payload: z.custom<{ test: string }>() });

      // Both should succeed (different plugins)
      await eventBus.subscribe({
        pluginId: "plugin-a",
        hook: testHook,
        listener: async () => {},
        options: {
          mode: "work-queue",
          workerGroup: "sync", staleAfterSeconds: "never",
        },
      });

      await eventBus.subscribe({
        pluginId: "plugin-b",
        hook: testHook,
        listener: async () => {},
        options: {
          mode: "work-queue",
          workerGroup: "sync", staleAfterSeconds: "never",
        },
      });

      // No error - different namespaces
      expect(true).toBe(true);
    });
  });

  describe("Plugin Namespacing", () => {
    it("should namespace workerGroup by plugin ID", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "hook", payload: z.custom<{ test: string }>() });
      const calls: string[] = [];

      await eventBus.subscribe({
        pluginId: "plugin-a",
        hook: testHook,
        listener: async () => {
          calls.push("a");
        },
        options: {
          mode: "work-queue",
          workerGroup: "sync", staleAfterSeconds: "never",
        },
      });

      await eventBus.subscribe({
        pluginId: "plugin-b",
        hook: testHook,
        listener: async () => {
          calls.push("b");
        },
        options: {
          mode: "work-queue",
          workerGroup: "sync", staleAfterSeconds: "never",
        },
      });

      await eventBus.emit({ hook: testHook, payload: { test: "data" } });

      // Wait for processing
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Both should execute (different namespaces: plugin-a.sync and plugin-b.sync)
      expect(calls).toContain("a");
      expect(calls).toContain("b");
    });

    it("should create unique consumer groups for broadcast mode", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "hook", payload: z.custom<{ test: string }>() });
      const calls: number[] = [];

      // Two broadcast subscribers from same plugin
      await eventBus.subscribe({
        pluginId: "plugin-a",
        hook: testHook,
        listener: async () => {
          calls.push(1);
        },
        options: { mode: "broadcast" },
      });

      await eventBus.subscribe({
        pluginId: "plugin-a",
        hook: testHook,
        listener: async () => {
          calls.push(2);
        },
        options: { mode: "broadcast" },
      });

      await eventBus.emit({ hook: testHook, payload: { test: "data" } });

      // Wait for processing
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Both should receive (each gets unique consumer group with instance ID)
      // Note: They both execute because they have different consumer groups
      expect(calls.length).toBeGreaterThanOrEqual(1);
      expect(calls.length).toBeLessThanOrEqual(2);
    });
  });

  describe("Unsubscribe", () => {
    it("should unsubscribe and stop receiving events", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "hook", payload: z.custom<{ test: string }>() });
      const calls: number[] = [];

      const unsubscribe = await eventBus.subscribe({
        pluginId: "test-plugin",
        hook: testHook,
        listener: async () => {
          calls.push(1);
        },
        options: { mode: "broadcast" },
      });

      await eventBus.emit({ hook: testHook, payload: { test: "data" } });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(calls.length).toBe(1);

      // Unsubscribe
      await unsubscribe();

      // Emit again
      await eventBus.emit({ hook: testHook, payload: { test: "data" } });
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Should not receive second event
      expect(calls.length).toBe(1);
    });

    it("should remove workerGroup from tracking on unsubscribe", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "hook", payload: z.custom<{ test: string }>() });

      const unsubscribe = await eventBus.subscribe({
        pluginId: "test-plugin",
        hook: testHook,
        listener: async () => {},
        options: {
          mode: "work-queue",
          workerGroup: "sync", staleAfterSeconds: "never",
        },
      });

      // Unsubscribe
      await unsubscribe();

      // Should be able to re-use the same workerGroup name
      await eventBus.subscribe({
        pluginId: "test-plugin",
        hook: testHook,
        listener: async () => {},
        options: {
          mode: "work-queue",
          workerGroup: "sync", staleAfterSeconds: "never",
        },
      });

      // No error!
      expect(true).toBe(true);
    });

    it("should stop queue when all listeners unsubscribe", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "hook", payload: z.custom<{ test: string }>() });

      const unsubscribe1 = await eventBus.subscribe({
        pluginId: "test-plugin",
        hook: testHook,
        listener: async () => {},
        options: { mode: "broadcast" },
      });

      const unsubscribe2 = await eventBus.subscribe({
        pluginId: "test-plugin",
        hook: testHook,
        listener: async () => {},
        options: { mode: "broadcast" },
      });

      // Unsubscribe both
      await unsubscribe1();
      await unsubscribe2();

      // Successfully unsubscribed without errors
      expect(true).toBe(true);
    });
  });

  describe("Error Handling", () => {
    it("should log listener errors", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "hook", payload: z.custom<{ test: string }>() });

      await eventBus.subscribe({
        pluginId: "test-plugin",
        hook: testHook,
        listener: async () => {
          throw new Error("Listener failed");
        },
        options: {
          mode: "work-queue",
          workerGroup: "fail-group", staleAfterSeconds: "never",
          maxRetries: 0,
        },
      });

      // Emit - should not throw
      await eventBus.emit({ hook: testHook, payload: { test: "data" } });

      // Wait for async processing
      await new Promise((resolve) => setTimeout(resolve, 100));

      // Error should be logged
      expect(mockLogger.error).toHaveBeenCalled();
    });
  });

  describe("Hook Emission", () => {
    it("should create queue channel lazily on first emit", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "hook", payload: z.custom<{ test: string }>() });

      // Emit creates the queue lazily
      await eventBus.emit({ hook: testHook, payload: { test: "data" } });

      // No errors - queue was created
      expect(true).toBe(true);
    });

    it("should deliver payload to all subscribers", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "hook", payload: z.custom<{ value: number }>() });
      const received: number[] = [];

      await eventBus.subscribe({
        pluginId: "plugin-1",
        hook: testHook,
        listener: async (payload) => {
          received.push(payload.value);
        },
        options: { mode: "broadcast" },
      });

      await eventBus.subscribe({
        pluginId: "plugin-2",
        hook: testHook,
        listener: async (payload) => {
          received.push(payload.value * 2);
        },
        options: { mode: "broadcast" },
      });

      await eventBus.emit({ hook: testHook, payload: { value: 10 } });

      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(received).toContain(10);
      expect(received).toContain(20);
    });
  });

  describe("Actor metadata", () => {
    it("delivers the system actor by default when no meta is provided", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "actor.hook", payload: z.custom<{ value: number }>() });
      let receivedActor: unknown;

      await eventBus.subscribe({
        pluginId: "plugin-1",
        hook: testHook,
        listener: async (_payload, meta) => {
          receivedActor = meta?.actor;
        },
        options: { mode: "broadcast" },
      });

      await eventBus.emit({ hook: testHook, payload: { value: 1 } });
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(receivedActor).toEqual(SYSTEM_ACTOR);
    });

    it("delivers the provided actor alongside the payload", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "actor.hook", payload: z.custom<{ value: number }>() });
      let received: { value: number } | undefined;
      let receivedActor: unknown;

      await eventBus.subscribe({
        pluginId: "plugin-1",
        hook: testHook,
        listener: async (payload, meta) => {
          received = payload;
          receivedActor = meta?.actor;
        },
        options: { mode: "broadcast" },
      });

      const actor = { type: "user", id: "user-1", name: "Nico" } as const;
      await eventBus.emit({
        hook: testHook,
        payload: { value: 7 },
        meta: { actor },
      });
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(received).toEqual({ value: 7 });
      expect(receivedActor).toEqual(actor);
    });

    it("delivers actor meta on instance-local emit", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "actor.local", payload: z.custom<{ value: number }>() });
      let receivedActor: unknown;

      await eventBus.subscribe({
        pluginId: "plugin-1",
        hook: testHook,
        listener: async (_payload, meta) => {
          receivedActor = meta?.actor;
        },
        options: { mode: "instance-local" },
      });

      const actor = {
        type: "application",
        id: "app-deploybot",
        name: "Deploy Bot",
      } as const;
      await eventBus.emitLocal({
        hook: testHook,
        payload: { value: 1 },
        meta: { actor },
      });

      expect(receivedActor).toEqual(actor);
    });
  });

  describe("Delivery", () => {
    const hook = defineHook({
      plugin: { pluginId: "test" },
      id: "delivery",
      payload: z.object({ value: z.number() }),
    });
    const listen = async ({
      options,
      pluginId = "test-plugin",
    }: {
      options: HookSubscribeOptions;
      pluginId?: string;
    }) => {
      const events: Array<string | undefined> = [];
      const unsubscribe = await eventBus.subscribe({
        pluginId,
        hook,
        listener: async (_payload, meta) => {
          events.push(meta?.eventId);
        },
        options,
      });
      return { events, unsubscribe };
    };

    it("two broadcast listeners of one plugin both hear every event", async () => {
      const a = await listen({ options: { mode: "broadcast" } });
      const b = await listen({ options: { mode: "broadcast" } });
      await eventBus.emit({ hook, payload: { value: 1 } });
      expect([a.events.length, b.events.length]).toEqual([1, 1]);
    });

    it("gives every event an id that all listeners share", async () => {
      const a = await listen({ options: { mode: "broadcast" } });
      const b = await listen({
        options: { mode: "work-queue", workerGroup: "work", staleAfterSeconds: "never" },
      });
      await eventBus.emit({ hook, payload: { value: 1 } });
      await eventBus.emit({ hook, payload: { value: 2 } });
      expect(a.events).toEqual(b.events);
      expect(new Set(a.events).size).toBe(2);
      expect(a.events[0]).toBeString();
    });

    it("declares a broadcast group as this instance's, a worker group as shared", async () => {
      const seen: ConsumeOptions[] = [];
      const queue = mockQueueManager.getQueue<unknown>(hook.queueId);
      const { consume } = queue;
      queue.consume = async (args) => {
        seen.push(args.options);
        return await consume(args);
      };
      await listen({ options: { mode: "broadcast" } });
      await listen({
        options: { mode: "work-queue", workerGroup: "work", staleAfterSeconds: "never", maxRetries: 5 },
      });
      expect(seen).toEqual([
        expect.objectContaining({ groupLifetime: "instance", maxRetries: 0 }),
        {
          consumerGroup: "test-plugin.work",
          groupLifetime: "shared",
          maxRetries: 5,
        },
      ]);
    });

    it("a subscription made after the last one ended works (a reinstalled plugin)", async () => {
      const options = { mode: "work-queue", workerGroup: "work", staleAfterSeconds: "never" } as const;
      const first = await listen({ options });
      await first.unsubscribe({ deleteGroup: true });
      await eventBus.emit({ hook, payload: { value: 1 } });
      const second = await listen({ options });
      await eventBus.emit({ hook, payload: { value: 2 } });
      expect([first.events.length, second.events.length]).toEqual([0, 1]);
    });

    it("ending one subscription leaves the others", async () => {
      const a = await listen({ options: { mode: "broadcast" } });
      const b = await listen({ options: { mode: "broadcast" }, pluginId: "other" });
      await a.unsubscribe();
      await a.unsubscribe();
      await eventBus.emit({ hook, payload: { value: 1 } });
      expect([a.events.length, b.events.length]).toEqual([0, 1]);
    });
  });

  describe("Shutdown", () => {
    it("should stop all queue channels", async () => {
      const hook1 = defineHook({ plugin: { pluginId: "test" }, id: "hook1", payload: z.custom<{ test: string }>() });
      const hook2 = defineHook({ plugin: { pluginId: "test" }, id: "hook2", payload: z.custom<{ test: string }>() });

      await eventBus.subscribe({
        pluginId: "test-plugin",
        hook: hook1,
        listener: async () => {},
        options: { mode: "broadcast" },
      });
      await eventBus.subscribe({
        pluginId: "test-plugin",
        hook: hook2,
        listener: async () => {},
        options: { mode: "broadcast" },
      });

      await eventBus.shutdown();

      // All queues should be stopped
      expect(mockLogger.info).toHaveBeenCalledWith("EventBus shut down");
    });
  });

  describe("Instance-Local Hooks", () => {
    it("should subscribe via instance-local mode", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "local.hook", payload: z.custom<{ value: number }>() });
      const received: number[] = [];

      await eventBus.subscribe({
        pluginId: "test-plugin",
        hook: testHook,
        listener: async (payload) => {
          received.push(payload.value);
        },
        options: { mode: "instance-local" },
      });

      await eventBus.emitLocal({ hook: testHook, payload: { value: 42 } });

      // Local hooks are synchronous-ish (no queue involved)
      expect(received).toEqual([42]);
    });

    it("should call all local listeners on emitLocal", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "local.hook", payload: z.custom<{ value: string }>() });
      const calls: string[] = [];

      await eventBus.subscribe({
        pluginId: "plugin-a",
        hook: testHook,
        listener: async () => {
          calls.push("a");
        },
        options: { mode: "instance-local" },
      });

      await eventBus.subscribe({
        pluginId: "plugin-b",
        hook: testHook,
        listener: async () => {
          calls.push("b");
        },
        options: { mode: "instance-local" },
      });

      await eventBus.emitLocal({ hook: testHook, payload: { value: "test" } });

      expect(calls).toContain("a");
      expect(calls).toContain("b");
      expect(calls.length).toBe(2);
    });

    it("should isolate failures via Promise.allSettled - one listener error does not block others", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "local.hook", payload: z.custom<{ value: number }>() });
      const successfulCalls: number[] = [];

      await eventBus.subscribe({
        pluginId: "plugin-a",
        hook: testHook,
        listener: async (payload) => {
          successfulCalls.push(payload.value);
        },
        options: { mode: "instance-local" },
      });

      await eventBus.subscribe({
        pluginId: "plugin-b",
        hook: testHook,
        listener: async () => {
          throw new Error("Intentional failure");
        },
        options: { mode: "instance-local" },
      });

      await eventBus.subscribe({
        pluginId: "plugin-c",
        hook: testHook,
        listener: async (payload) => {
          successfulCalls.push(payload.value * 2);
        },
        options: { mode: "instance-local" },
      });

      // Should NOT throw despite plugin-b failing
      await eventBus.emitLocal({ hook: testHook, payload: { value: 10 } });

      // Both successful listeners should have executed
      expect(successfulCalls).toContain(10);
      expect(successfulCalls).toContain(20);
      expect(successfulCalls.length).toBe(2);

      // Error should be logged
      expect(mockLogger.error).toHaveBeenCalled();
      expect(mockLogger.warn).toHaveBeenCalled();
    });

    it("should unsubscribe local listeners correctly", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "local.hook", payload: z.custom<{ value: number }>() });
      const calls: number[] = [];

      const unsubscribe = await eventBus.subscribe({
        pluginId: "test-plugin",
        hook: testHook,
        listener: async (payload) => {
          calls.push(payload.value);
        },
        options: { mode: "instance-local" },
      });

      await eventBus.emitLocal({ hook: testHook, payload: { value: 1 } });
      expect(calls).toEqual([1]);

      // Unsubscribe
      await unsubscribe();

      await eventBus.emitLocal({ hook: testHook, payload: { value: 2 } });
      // Should NOT receive second event
      expect(calls).toEqual([1]);
    });

    it("should not trigger local listeners on distributed emit", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "local.hook", payload: z.custom<{ value: number }>() });
      const localCalls: number[] = [];
      const distributedCalls: number[] = [];

      await eventBus.subscribe({
        pluginId: "test-plugin",
        hook: testHook,
        listener: async (payload) => {
          localCalls.push(payload.value);
        },
        options: { mode: "instance-local" },
      });

      await eventBus.subscribe({
        pluginId: "test-plugin",
        hook: testHook,
        listener: async (payload) => {
          distributedCalls.push(payload.value);
        },
        options: { mode: "broadcast" },
      });

      // Distributed emit - should only trigger distributed listener
      await eventBus.emit({ hook: testHook, payload: { value: 42 } });
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(distributedCalls).toContain(42);
      expect(localCalls).toEqual([]); // Local listener should NOT be triggered
    });

    it("should not trigger distributed listeners on emitLocal", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "local.hook", payload: z.custom<{ value: number }>() });
      const localCalls: number[] = [];
      const distributedCalls: number[] = [];

      await eventBus.subscribe({
        pluginId: "test-plugin",
        hook: testHook,
        listener: async (payload) => {
          localCalls.push(payload.value);
        },
        options: { mode: "instance-local" },
      });

      await eventBus.subscribe({
        pluginId: "test-plugin",
        hook: testHook,
        listener: async (payload) => {
          distributedCalls.push(payload.value);
        },
        options: { mode: "broadcast" },
      });

      // Local emit - should only trigger local listener
      await eventBus.emitLocal({ hook: testHook, payload: { value: 99 } });

      expect(localCalls).toEqual([99]);
      expect(distributedCalls).toEqual([]); // Distributed listener should NOT be triggered
    });

    it("should handle emitLocal with no listeners gracefully", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "no.listeners", payload: z.custom<{ value: number }>() });

      // Should not throw
      await eventBus.emitLocal({ hook: testHook, payload: { value: 42 } });

      expect(mockLogger.debug).toHaveBeenCalledWith(
        `No local listeners for hook: ${testHook.id}`
      );
    });

    it("should drop emit (not enqueue) when no listeners are registered", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "emit.no.listeners", payload: z.custom<{ value: number }>() });

      // Capture queue creation: getQueue is invoked lazily on enqueue.
      const before = (mockQueueManager as any).getQueue?.mock?.calls?.length ?? 0;

      await eventBus.emit({ hook: testHook, payload: { value: 1 } });
      await eventBus.emit({ hook: testHook, payload: { value: 2 } });

      const after = (mockQueueManager as any).getQueue?.mock?.calls?.length ?? 0;
      // No queue should be created and no enqueue should occur for an
      // entirely unsubscribed hook — otherwise jobs would pile up forever.
      expect(after).toBe(before);

      expect(mockLogger.debug).toHaveBeenCalledWith(
        `Dropped hook ${testHook.id}: no listeners registered`,
      );
    });

    it("should enqueue when at least one distributed listener is registered", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "emit.with.listener", payload: z.custom<{ value: number }>() });
      const received: number[] = [];
      await eventBus.subscribe({
        pluginId: "test-plugin",
        hook: testHook,
        listener: async (payload) => {
          received.push(payload.value);
        },
        options: { mode: "broadcast" },
      });

      await eventBus.emit({ hook: testHook, payload: { value: 7 } });
      // Allow the mock queue to deliver synchronously.
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(received).toContain(7);
    });

    it("logs and swallows a delivery failure of a best-effort hook", async () => {
      const { bus, hook, logger } = await failingBus({ bestEffort: true });
      await bus.emit({ hook, payload: { value: 1 } });
      expect(logger.warn).toHaveBeenCalled();
    });

    it("throws a delivery failure of a regular hook at the emitter", async () => {
      const { bus, hook } = await failingBus({ bestEffort: false });
      await expect(bus.emit({ hook, payload: { value: 1 } })).rejects.toThrow(
        "queue down",
      );
    });

    it("should enqueue when at least one instance-local listener is registered", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "emit.with.local.listener", payload: z.custom<{ value: number }>() });
      await eventBus.subscribe({
        pluginId: "test-plugin",
        hook: testHook,
        listener: async () => {},
        options: {
          mode: "instance-local",
        },
      });

      // They hear `emitLocal` only: a queued event would wait for a consumer
      // that never comes.
      await eventBus.emit({ hook: testHook, payload: { value: 1 } });
      expect(mockLogger.debug).toHaveBeenCalledWith(
        `Dropped hook ${testHook.id}: no listeners registered`,
      );
    });
  });

  describe("Payload parsing", () => {
    const hook = defineHook({
      plugin: { pluginId: "test" },
      id: "parsed",
      payload: z.object({ value: z.number(), label: z.string().default("x") }),
    });

    it("delivers the payload parsed by the hook's schema", async () => {
      const received: unknown[] = [];
      const deliver = bindHookListener({
        hook,
        listener: async (payload) => {
          received.push(payload);
        },
      });
      await deliver({ value: 1, stale: true }, { actor: SYSTEM_ACTOR });
      expect(received).toEqual([{ value: 1, label: "x" }]);
    });

    it("rejects a payload the schema refuses as unrecoverable (no retry)", async () => {
      const listener = async () => {};
      const deliver = bindHookListener({ hook, listener });
      let thrown: unknown;
      try {
        await deliver({ value: "nope" }, { actor: SYSTEM_ACTOR });
      } catch (error) {
        thrown = error;
      }
      expect(isUnrecoverableJobError(thrown)).toBe(true);
      expect(String(thrown)).toContain("test.parsed");
    });

    it("does not compile a listener that disagrees with the hook", () => {
      bindHookListener({
        // @ts-expect-error -- the hook's payload has no `count`.
        hook,
        listener: async (payload: { count: number }) => {
          void payload;
        },
      });
    });
  });
});
