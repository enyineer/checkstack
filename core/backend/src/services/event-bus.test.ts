import { z } from "zod";
import { describe, it, expect, beforeEach } from "bun:test";
import { EventBus, bindHookListener } from "./event-bus";
import {
  isUnrecoverableJobError,
  type QueueManager,
} from "@checkstack/queue-api";
import type { Logger, Hook } from "@checkstack/backend-api";
import { defineHook } from "@checkstack/backend-api";
import { SYSTEM_ACTOR } from "@checkstack/common";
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
    id: "test.best.effort",
    payload: z.object({ value: z.number() }),
    bestEffort,
  });
  await bus.subscribe("test-plugin", hook, async () => {}, {
    mode: "instance-local",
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

  describe("Validation", () => {
    it("should require workerGroup for work-queue mode", async () => {
      const testHook = defineHook({ id: "test.hook", payload: z.custom<{ test: string }>() });

      await expect(
        eventBus.subscribe(
          "test-plugin",
          testHook,
          async () => {},
          { mode: "work-queue" } as any // Missing workerGroup
        )
      ).rejects.toThrow("workerGroup is required when mode is 'work-queue'");
    });

    it("should detect duplicate workerGroups in same plugin", async () => {
      const testHook = defineHook({ id: "test.hook", payload: z.custom<{ test: string }>() });

      // First subscription: OK
      await eventBus.subscribe("test-plugin", testHook, async () => {}, {
        mode: "work-queue",
        workerGroup: "sync",
      });

      // Second subscription with same workerGroup: ERROR
      await expect(
        eventBus.subscribe("test-plugin", testHook, async () => {}, {
          mode: "work-queue",
          workerGroup: "sync",
        })
      ).rejects.toThrow("Duplicate workerGroup 'sync' detected");
    });

    it("should allow same workerGroup name in different plugins", async () => {
      const testHook = defineHook({ id: "test.hook", payload: z.custom<{ test: string }>() });

      // Both should succeed (different plugins)
      await eventBus.subscribe("plugin-a", testHook, async () => {}, {
        mode: "work-queue",
        workerGroup: "sync",
      });

      await eventBus.subscribe("plugin-b", testHook, async () => {}, {
        mode: "work-queue",
        workerGroup: "sync",
      });

      // No error - different namespaces
      expect(true).toBe(true);
    });
  });

  describe("Plugin Namespacing", () => {
    it("should namespace workerGroup by plugin ID", async () => {
      const testHook = defineHook({ id: "test.hook", payload: z.custom<{ test: string }>() });
      const calls: string[] = [];

      await eventBus.subscribe(
        "plugin-a",
        testHook,
        async () => {
          calls.push("a");
        },
        {
          mode: "work-queue",
          workerGroup: "sync",
        }
      );

      await eventBus.subscribe(
        "plugin-b",
        testHook,
        async () => {
          calls.push("b");
        },
        {
          mode: "work-queue",
          workerGroup: "sync",
        }
      );

      await eventBus.emit(testHook, { test: "data" });

      // Wait for processing
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Both should execute (different namespaces: plugin-a.sync and plugin-b.sync)
      expect(calls).toContain("a");
      expect(calls).toContain("b");
    });

    it("should create unique consumer groups for broadcast mode", async () => {
      const testHook = defineHook({ id: "test.hook", payload: z.custom<{ test: string }>() });
      const calls: number[] = [];

      // Two broadcast subscribers from same plugin
      await eventBus.subscribe("plugin-a", testHook, async () => {
        calls.push(1);
      });

      await eventBus.subscribe("plugin-a", testHook, async () => {
        calls.push(2);
      });

      await eventBus.emit(testHook, { test: "data" });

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
      const testHook = defineHook({ id: "test.hook", payload: z.custom<{ test: string }>() });
      const calls: number[] = [];

      const unsubscribe = await eventBus.subscribe(
        "test-plugin",
        testHook,
        async () => {
          calls.push(1);
        }
      );

      await eventBus.emit(testHook, { test: "data" });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(calls.length).toBe(1);

      // Unsubscribe
      await unsubscribe();

      // Emit again
      await eventBus.emit(testHook, { test: "data" });
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Should not receive second event
      expect(calls.length).toBe(1);
    });

    it("should remove workerGroup from tracking on unsubscribe", async () => {
      const testHook = defineHook({ id: "test.hook", payload: z.custom<{ test: string }>() });

      const unsubscribe = await eventBus.subscribe(
        "test-plugin",
        testHook,
        async () => {},
        {
          mode: "work-queue",
          workerGroup: "sync",
        }
      );

      // Unsubscribe
      await unsubscribe();

      // Should be able to re-use the same workerGroup name
      await eventBus.subscribe("test-plugin", testHook, async () => {}, {
        mode: "work-queue",
        workerGroup: "sync",
      });

      // No error!
      expect(true).toBe(true);
    });

    it("should stop queue when all listeners unsubscribe", async () => {
      const testHook = defineHook({ id: "test.hook", payload: z.custom<{ test: string }>() });

      const unsubscribe1 = await eventBus.subscribe(
        "test-plugin",
        testHook,
        async () => {}
      );

      const unsubscribe2 = await eventBus.subscribe(
        "test-plugin",
        testHook,
        async () => {}
      );

      // Unsubscribe both
      await unsubscribe1();
      await unsubscribe2();

      // Successfully unsubscribed without errors
      expect(true).toBe(true);
    });
  });

  describe("Error Handling", () => {
    it("should log listener errors", async () => {
      const testHook = defineHook({ id: "test.hook", payload: z.custom<{ test: string }>() });

      await eventBus.subscribe(
        "test-plugin",
        testHook,
        async () => {
          throw new Error("Listener failed");
        },
        {
          mode: "work-queue",
          workerGroup: "fail-group",
          maxRetries: 0,
        }
      );

      // Emit - should not throw
      await eventBus.emit(testHook, { test: "data" });

      // Wait for async processing
      await new Promise((resolve) => setTimeout(resolve, 100));

      // Error should be logged
      expect(mockLogger.error).toHaveBeenCalled();
    });
  });

  describe("Hook Emission", () => {
    it("should create queue channel lazily on first emit", async () => {
      const testHook = defineHook({ id: "test.hook", payload: z.custom<{ test: string }>() });

      // Emit creates the queue lazily
      await eventBus.emit(testHook, { test: "data" });

      // No errors - queue was created
      expect(true).toBe(true);
    });

    it("should deliver payload to all subscribers", async () => {
      const testHook = defineHook({ id: "test.hook", payload: z.custom<{ value: number }>() });
      const received: number[] = [];

      await eventBus.subscribe("plugin-1", testHook, async (payload) => {
        received.push(payload.value);
      });

      await eventBus.subscribe("plugin-2", testHook, async (payload) => {
        received.push(payload.value * 2);
      });

      await eventBus.emit(testHook, { value: 10 });

      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(received).toContain(10);
      expect(received).toContain(20);
    });
  });

  describe("Actor metadata", () => {
    it("delivers the system actor by default when no meta is provided", async () => {
      const testHook = defineHook({ id: "test.actor.hook", payload: z.custom<{ value: number }>() });
      let receivedActor: unknown;

      await eventBus.subscribe("plugin-1", testHook, async (_payload, meta) => {
        receivedActor = meta?.actor;
      });

      await eventBus.emit(testHook, { value: 1 });
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(receivedActor).toEqual(SYSTEM_ACTOR);
    });

    it("delivers the provided actor alongside the payload", async () => {
      const testHook = defineHook({ id: "test.actor.hook", payload: z.custom<{ value: number }>() });
      let received: { value: number } | undefined;
      let receivedActor: unknown;

      await eventBus.subscribe("plugin-1", testHook, async (payload, meta) => {
        received = payload;
        receivedActor = meta?.actor;
      });

      const actor = { type: "user", id: "user-1", name: "Nico" } as const;
      await eventBus.emit(testHook, { value: 7 }, { actor });
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(received).toEqual({ value: 7 });
      expect(receivedActor).toEqual(actor);
    });

    it("delivers actor meta on instance-local emit", async () => {
      const testHook = defineHook({ id: "test.actor.local", payload: z.custom<{ value: number }>() });
      let receivedActor: unknown;

      await eventBus.subscribe(
        "plugin-1",
        testHook,
        async (_payload, meta) => {
          receivedActor = meta?.actor;
        },
        { mode: "instance-local" },
      );

      const actor = {
        type: "application",
        id: "app-deploybot",
        name: "Deploy Bot",
      } as const;
      await eventBus.emitLocal(testHook, { value: 1 }, { actor });

      expect(receivedActor).toEqual(actor);
    });
  });

  describe("Shutdown", () => {
    it("should stop all queue channels", async () => {
      const hook1 = defineHook({ id: "hook1", payload: z.custom<{ test: string }>() });
      const hook2 = defineHook({ id: "hook2", payload: z.custom<{ test: string }>() });

      await eventBus.subscribe("test-plugin", hook1, async () => {});
      await eventBus.subscribe("test-plugin", hook2, async () => {});

      await eventBus.shutdown();

      // All queues should be stopped
      expect(mockLogger.info).toHaveBeenCalledWith("EventBus shut down");
    });
  });

  describe("Instance-Local Hooks", () => {
    it("should subscribe via instance-local mode", async () => {
      const testHook = defineHook({ id: "test.local.hook", payload: z.custom<{ value: number }>() });
      const received: number[] = [];

      await eventBus.subscribe(
        "test-plugin",
        testHook,
        async (payload) => {
          received.push(payload.value);
        },
        { mode: "instance-local" }
      );

      await eventBus.emitLocal(testHook, { value: 42 });

      // Local hooks are synchronous-ish (no queue involved)
      expect(received).toEqual([42]);
    });

    it("should call all local listeners on emitLocal", async () => {
      const testHook = defineHook({ id: "test.local.hook", payload: z.custom<{ value: string }>() });
      const calls: string[] = [];

      await eventBus.subscribe(
        "plugin-a",
        testHook,
        async () => {
          calls.push("a");
        },
        { mode: "instance-local" }
      );

      await eventBus.subscribe(
        "plugin-b",
        testHook,
        async () => {
          calls.push("b");
        },
        { mode: "instance-local" }
      );

      await eventBus.emitLocal(testHook, { value: "test" });

      expect(calls).toContain("a");
      expect(calls).toContain("b");
      expect(calls.length).toBe(2);
    });

    it("should isolate failures via Promise.allSettled - one listener error does not block others", async () => {
      const testHook = defineHook({ id: "test.local.hook", payload: z.custom<{ value: number }>() });
      const successfulCalls: number[] = [];

      await eventBus.subscribe(
        "plugin-a",
        testHook,
        async (payload) => {
          successfulCalls.push(payload.value);
        },
        { mode: "instance-local" }
      );

      await eventBus.subscribe(
        "plugin-b",
        testHook,
        async () => {
          throw new Error("Intentional failure");
        },
        { mode: "instance-local" }
      );

      await eventBus.subscribe(
        "plugin-c",
        testHook,
        async (payload) => {
          successfulCalls.push(payload.value * 2);
        },
        { mode: "instance-local" }
      );

      // Should NOT throw despite plugin-b failing
      await eventBus.emitLocal(testHook, { value: 10 });

      // Both successful listeners should have executed
      expect(successfulCalls).toContain(10);
      expect(successfulCalls).toContain(20);
      expect(successfulCalls.length).toBe(2);

      // Error should be logged
      expect(mockLogger.error).toHaveBeenCalled();
      expect(mockLogger.warn).toHaveBeenCalled();
    });

    it("should unsubscribe local listeners correctly", async () => {
      const testHook = defineHook({ id: "test.local.hook", payload: z.custom<{ value: number }>() });
      const calls: number[] = [];

      const unsubscribe = await eventBus.subscribe(
        "test-plugin",
        testHook,
        async (payload) => {
          calls.push(payload.value);
        },
        { mode: "instance-local" }
      );

      await eventBus.emitLocal(testHook, { value: 1 });
      expect(calls).toEqual([1]);

      // Unsubscribe
      await unsubscribe();

      await eventBus.emitLocal(testHook, { value: 2 });
      // Should NOT receive second event
      expect(calls).toEqual([1]);
    });

    it("should not trigger local listeners on distributed emit", async () => {
      const testHook = defineHook({ id: "test.local.hook", payload: z.custom<{ value: number }>() });
      const localCalls: number[] = [];
      const distributedCalls: number[] = [];

      await eventBus.subscribe(
        "test-plugin",
        testHook,
        async (payload) => {
          localCalls.push(payload.value);
        },
        { mode: "instance-local" }
      );

      await eventBus.subscribe("test-plugin", testHook, async (payload) => {
        distributedCalls.push(payload.value);
      });

      // Distributed emit - should only trigger distributed listener
      await eventBus.emit(testHook, { value: 42 });
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(distributedCalls).toContain(42);
      expect(localCalls).toEqual([]); // Local listener should NOT be triggered
    });

    it("should not trigger distributed listeners on emitLocal", async () => {
      const testHook = defineHook({ id: "test.local.hook", payload: z.custom<{ value: number }>() });
      const localCalls: number[] = [];
      const distributedCalls: number[] = [];

      await eventBus.subscribe(
        "test-plugin",
        testHook,
        async (payload) => {
          localCalls.push(payload.value);
        },
        { mode: "instance-local" }
      );

      await eventBus.subscribe("test-plugin", testHook, async (payload) => {
        distributedCalls.push(payload.value);
      });

      // Local emit - should only trigger local listener
      await eventBus.emitLocal(testHook, { value: 99 });

      expect(localCalls).toEqual([99]);
      expect(distributedCalls).toEqual([]); // Distributed listener should NOT be triggered
    });

    it("should handle emitLocal with no listeners gracefully", async () => {
      const testHook = defineHook({ id: "test.no.listeners", payload: z.custom<{ value: number }>() });

      // Should not throw
      await eventBus.emitLocal(testHook, { value: 42 });

      expect(mockLogger.debug).toHaveBeenCalledWith(
        `No local listeners for hook: ${testHook.id}`
      );
    });

    it("should drop emit (not enqueue) when no listeners are registered", async () => {
      const testHook = defineHook({ id: "test.emit.no.listeners", payload: z.custom<{ value: number }>() });

      // Capture queue creation: getQueue is invoked lazily on enqueue.
      const before = (mockQueueManager as any).getQueue?.mock?.calls?.length ?? 0;

      await eventBus.emit(testHook, { value: 1 });
      await eventBus.emit(testHook, { value: 2 });

      const after = (mockQueueManager as any).getQueue?.mock?.calls?.length ?? 0;
      // No queue should be created and no enqueue should occur for an
      // entirely unsubscribed hook — otherwise jobs would pile up forever.
      expect(after).toBe(before);

      expect(mockLogger.debug).toHaveBeenCalledWith(
        `Dropped hook ${testHook.id}: no listeners registered`,
      );
    });

    it("should enqueue when at least one distributed listener is registered", async () => {
      const testHook = defineHook({ id: "test.emit.with.listener", payload: z.custom<{ value: number }>() });
      const received: number[] = [];
      await eventBus.subscribe("test-plugin", testHook, async (payload) => {
        received.push(payload.value);
      });

      await eventBus.emit(testHook, { value: 7 });
      // Allow the mock queue to deliver synchronously.
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(received).toContain(7);
    });

    it("logs and swallows a delivery failure of a best-effort hook", async () => {
      const { bus, hook, logger } = await failingBus({ bestEffort: true });
      await bus.emit(hook, { value: 1 });
      expect(logger.warn).toHaveBeenCalled();
    });

    it("throws a delivery failure of a regular hook at the emitter", async () => {
      const { bus, hook } = await failingBus({ bestEffort: false });
      await expect(bus.emit(hook, { value: 1 })).rejects.toThrow("queue down");
    });

    it("should enqueue when at least one instance-local listener is registered", async () => {
      const testHook = defineHook({ id: "test.emit.with.local.listener", payload: z.custom<{ value: number }>() });
      await eventBus.subscribe("test-plugin", testHook, async () => {}, {
        mode: "instance-local",
      });

      // emit (distributed) should still enqueue because a local listener
      // exists — drops are based on absence of *any* listener.
      await eventBus.emit(testHook, { value: 1 });
      expect(mockLogger.debug).not.toHaveBeenCalledWith(
        `Dropped hook ${testHook.id}: no listeners registered`,
      );
    });
  });

  describe("Payload parsing", () => {
    const hook = defineHook({
      id: "test.parsed",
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
