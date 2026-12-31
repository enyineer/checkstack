import { testPluginMetadata } from "@checkstack/common";
import { describe, it, expect, beforeEach, mock } from "bun:test";
import { SignalServiceImpl } from "../src/signal-service-impl";
import { SIGNAL_BROADCAST_HOOK, SIGNAL_USER_HOOK } from "../src/hooks";
import { createSignal } from "@checkstack/signal-common";
import { z } from "zod";
import type { EventBus } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";

// Test signals
const fixturePlugin = testPluginMetadata({ pluginId: "test" });

const TEST_BROADCAST_SIGNAL = createSignal({
  plugin: fixturePlugin,
  id: "broadcast",
  scope: "plugin",
  payloadSchema: z.object({ message: z.string() }),
});

const TEST_USER_SIGNAL = createSignal({
  plugin: fixturePlugin,
  id: "user",
  scope: "plugin",
  payloadSchema: z.object({ notification: z.string(), count: z.number() }),
});

describe("SignalServiceImpl", () => {
  let signalService: SignalServiceImpl;
  let mockEventBus: EventBus;
  let mockLogger: Logger;
  let emittedEvents: Array<{ hook: unknown; payload: unknown }>;

  beforeEach(() => {
    emittedEvents = [];

    mockEventBus = {
      emit: mock(
        async ({ hook, payload }: { hook: unknown; payload: unknown }) => {
          emittedEvents.push({ hook, payload });
        },
      ),
      subscribe: mock(async () => {}),
      shutdown: mock(async () => {}),
    } as unknown as EventBus;

    mockLogger = {
      debug: mock(() => {}),
      info: mock(() => {}),
      warn: mock(() => {}),
      error: mock(() => {}),
      child: mock(() => mockLogger),
    } as unknown as Logger;

    signalService = new SignalServiceImpl(mockEventBus, mockLogger);
  });

  describe("broadcast", () => {
    it("should emit broadcast signal to EventBus", async () => {
      const payload = { message: "Hello, World!" };

      await signalService.broadcast({ signal: TEST_BROADCAST_SIGNAL, payload });

      expect(emittedEvents).toHaveLength(1);
      expect(emittedEvents[0].hook).toBe(SIGNAL_BROADCAST_HOOK);

      const message = emittedEvents[0].payload as {
        signalId: string;
        pluginId: string;
        payload: typeof payload;
        timestamp: string;
      };
      expect(message.signalId).toBe("test.broadcast");
      expect(message.pluginId).toBe("test");
      expect(message.payload).toEqual(payload);
      expect(typeof message.timestamp).toBe("string");
    });

    it("should log debug message when broadcasting", async () => {
      await signalService.broadcast({
        signal: TEST_BROADCAST_SIGNAL,
        payload: {
          message: "Test",
        },
      });

      expect(mockLogger.debug).toHaveBeenCalled();
    });

    it("should include ISO timestamp in signal message", async () => {
      const beforeTime = new Date().toISOString();
      await signalService.broadcast({
        signal: TEST_BROADCAST_SIGNAL,
        payload: {
          message: "Test",
        },
      });
      const afterTime = new Date().toISOString();

      const message = emittedEvents[0].payload as { timestamp: string };
      expect(message.timestamp >= beforeTime).toBe(true);
      expect(message.timestamp <= afterTime).toBe(true);
    });
  });

  describe("sendToUser", () => {
    it("should emit user signal to EventBus with userId", async () => {
      const userId = "user-123";
      const payload = { notification: "New message", count: 5 };

      await signalService.sendToUser({
        signal: TEST_USER_SIGNAL,
        userId,
        payload,
      });

      expect(emittedEvents).toHaveLength(1);
      expect(emittedEvents[0].hook).toBe(SIGNAL_USER_HOOK);

      const emitted = emittedEvents[0].payload as {
        userId: string;
        message: {
          signalId: string;
          pluginId: string;
          payload: typeof payload;
        };
      };
      expect(emitted.userId).toBe(userId);
      expect(emitted.message.signalId).toBe("test.user");
      expect(emitted.message.pluginId).toBe("test");
      expect(emitted.message.payload).toEqual(payload);
    });

    it("should log debug message with user and signal info", async () => {
      await signalService.sendToUser({
        signal: TEST_USER_SIGNAL,
        userId: "user-456",
        payload: {
          notification: "Alert",
          count: 1,
        },
      });

      expect(mockLogger.debug).toHaveBeenCalled();
    });
  });

  describe("sendToUsers", () => {
    it("should emit signal to multiple users", async () => {
      const userIds = ["user-1", "user-2", "user-3"];
      const payload = { notification: "Broadcast to users", count: 10 };

      await signalService.sendToUsers({
        signal: TEST_USER_SIGNAL,
        userIds,
        payload,
      });

      // Should emit one event per user
      expect(emittedEvents).toHaveLength(3);

      for (const [index, event] of emittedEvents.entries()) {
        expect(event.hook).toBe(SIGNAL_USER_HOOK);
        const emitted = event.payload as { userId: string };
        expect(emitted.userId).toBe(userIds[index]);
      }
    });

    it("should handle empty user array", async () => {
      await signalService.sendToUsers({
        signal: TEST_USER_SIGNAL,
        userIds: [],
        payload: {
          notification: "Empty",
          count: 0,
        },
      });

      expect(emittedEvents).toHaveLength(0);
    });

    it("should handle single user in array", async () => {
      await signalService.sendToUsers({
        signal: TEST_USER_SIGNAL,
        userIds: ["single-user"],
        payload: {
          notification: "Single",
          count: 1,
        },
      });

      expect(emittedEvents).toHaveLength(1);
    });
  });
});

describe("resilience: a signal failure never fails the caller's committed write", () => {
  let throwingService: SignalServiceImpl;
  let throwingLogger: Logger;
  let warnCalls: number;

  beforeEach(() => {
    warnCalls = 0;
    const throwingEventBus = {
      // Simulate a transient event-bus/queue outage on emit.
      emit: mock(async () => {
        throw new Error("event bus unavailable");
      }),
      subscribe: mock(async () => {}),
      shutdown: mock(async () => {}),
    } as unknown as EventBus;
    throwingLogger = {
      debug: mock(() => {}),
      info: mock(() => {}),
      warn: mock(() => {
        warnCalls += 1;
      }),
      error: mock(() => {}),
      child: mock(() => throwingLogger),
    } as unknown as Logger;
    throwingService = new SignalServiceImpl(throwingEventBus, throwingLogger);
  });

  it("broadcast resolves (does not throw) when the event bus emit fails, and logs a warning", async () => {
    await expect(
      throwingService.broadcast({
        signal: TEST_BROADCAST_SIGNAL,
        payload: { message: "hi" },
      }),
    ).resolves.toBeUndefined();
    expect(warnCalls).toBe(1);
  });

  it("sendToUser resolves when the event bus emit fails", async () => {
    await expect(
      throwingService.sendToUser({
        signal: TEST_USER_SIGNAL,
        userId: "u1",
        payload: {
          notification: "n",
          count: 1,
        },
      }),
    ).resolves.toBeUndefined();
    expect(warnCalls).toBe(1);
  });

  it("sendToUsers resolves when every per-user emit fails", async () => {
    await expect(
      throwingService.sendToUsers({
        signal: TEST_USER_SIGNAL,
        userIds: ["u1", "u2"],
        payload: {
          notification: "n",
          count: 1,
        },
      }),
    ).resolves.toBeUndefined();
    expect(warnCalls).toBe(2);
  });

  it("sendToAuthorizedUsers resolves when the auth-filter RPC fails", async () => {
    throwingService.setAuthClient({
      filterUsersByAccessRule: mock(async () => {
        throw new Error("auth rpc down");
      }),
    });
    await expect(
      throwingService.sendToAuthorizedUsers({
        signal: TEST_USER_SIGNAL,
        userIds: ["u1"],
        payload: { notification: "n", count: 1 },
        accessRule: { qualifiedId: "test.thing.read" },
      }),
    ).resolves.toBeUndefined();
    expect(warnCalls).toBe(1);
  });

  it("sendToAuthorizedUsers asks for access to the object the payload is about", async () => {
    const filter = mock(async () => []);
    throwingService.setAuthClient({ filterUsersByAccessRule: filter });
    await throwingService.sendToAuthorizedUsers({
      signal: TEST_USER_SIGNAL,
      userIds: ["u1"],
      payload: { notification: "n", count: 1 },
      accessRule: { qualifiedId: "test.thing.read" },
      resourceId: "thing-1",
    });
    expect(filter).toHaveBeenCalledWith({
      userIds: ["u1"],
      accessRule: "test.thing.read",
      resourceId: "thing-1",
    });
  });
});

describe("Signal Hooks", () => {
  it("should have correct hook IDs", () => {
    expect(SIGNAL_BROADCAST_HOOK.id).toBe("signal.broadcast.requested");
    expect(SIGNAL_USER_HOOK.id).toBe("signal.user-signal.requested");
  });

  it("should have consistent hook structure", () => {
    expect(SIGNAL_BROADCAST_HOOK).toHaveProperty("id");
    expect(SIGNAL_USER_HOOK).toHaveProperty("id");
  });
});
