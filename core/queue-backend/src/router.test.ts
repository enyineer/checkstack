import { describe, it, expect, mock } from "bun:test";
import { createQueueRouter } from "./router";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { call } from "@orpc/server";
import { z } from "zod";
import { Versioned } from "@checkstack/common";

describe("Queue Router", () => {
  const mockUser = {
    id: "test-user",
    accessRules: ["*"],
    roles: ["admin"],
  } as any;

  const mockPlugins = [
    {
      id: "memory",
      label: "In-Memory Queue",
      description: "Simple in-memory queue for testing",
      isDefault: true,
      capabilities: {
        distributed: false,
        persistent: false,
        recurring: true,
        delay: true,
        priority: true,
      },
      config: new Versioned({ version: 1, schema: z.object({}) }),
    },
  ];

  const mockManager: any = {
    getPlugins: mock(() => mockPlugins),
    getPlugin: mock((id: string) => mockPlugins.find((p) => p.id === id)),
    getActivePlugin: mock(() => "memory"),
    getActiveState: mock(() => ({ status: "active", pluginId: "memory" })),
    testBackend: mock(() =>
      Promise.resolve({ ok: true, message: "ready", durationMs: 3 })
    ),
    setActiveBackend: mock(() =>
      Promise.resolve({ success: true, migratedRecurringJobs: 0, warnings: [] })
    ),
    getConfigView: mock(() =>
      Promise.resolve({
        config: { concurrency: 10 },
        storedSecretFields: ["password"],
      }),
    ),
    getAggregatedStats: mock(() =>
      Promise.resolve({
        pending: 50,
        delayed: 4,
        processing: 5,
        completed: 100,
        failed: 2,
        consumerGroups: 3,
        scope: "instance" as const,
      })
    ),
    listSkippedJobs: mock(() =>
      Promise.resolve([
        {
          label: "Alert the people on call",
          queue: "problems",
          consumerGroup: "oncall.oncall-problem-opened",
          count: 3,
          oldestDueAt: new Date(0),
          lastSkippedAt: new Date(1),
        },
      ])
    ),
    listJobs: mock(() =>
      Promise.resolve({ items: [], total: 0, hasMore: false })
    ),
  };

  const mockSettings: any = {
    get: mock(() =>
      Promise.resolve({ warningThreshold: 100, criticalThreshold: 500 })
    ),
    set: mock(() => Promise.resolve()),
  };

  const router = createQueueRouter({
    settings: mockSettings,
  });

  it("getConfiguration returns the active backend's settings without its secrets", async () => {
    // The row belongs to the host, so reading it as this plugin found nothing
    // and the settings page showed an empty form for a configured Redis.
    const getConfigView = mock(async () => ({
      config: { host: "redis.internal" },
      storedSecretFields: ["password"],
    }));
    const context = createMockRpcContext({
      user: mockUser,
      queueManager: {
        ...mockManager,
        getConfigView,
      },
    });
    const result = await call(router.getConfiguration, undefined, { context });
    expect(result).toMatchObject({
      config: { host: "redis.internal" },
      storedSecretFields: ["password"],
    });
  });

  it("getPlugins returns list of plugins", async () => {
    const context = createMockRpcContext({
      user: mockUser,
      queueManager: mockManager,
    });

    const result = await call(router.getPlugins, undefined, { context });
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("memory");
    // The declared capabilities and default travel to the settings page.
    expect(result[0].label).toBe("In-Memory Queue");
    expect(result[0].isDefault).toBe(true);
    expect(result[0].capabilities).toEqual({
      distributed: false,
      persistent: false,
      recurring: true,
      delay: true,
      priority: true,
    });
  });

  it("getConfiguration reports an unavailable backend instead of failing", async () => {
    const context = createMockRpcContext({
      user: mockUser,
      queueManager: {
        ...mockManager,
        getActivePlugin: mock(() => "bullmq"),
        getPlugin: mock(() => undefined),
        getActiveState: mock(() => ({
          status: "unavailable",
          pluginId: "bullmq",
          reason: "plugin 'queue-bullmq' was uninstalled",
        })),
      },
    });

    const result = await call(router.getConfiguration, undefined, { context });
    expect(result).toMatchObject({
      pluginId: "bullmq",
      status: "unavailable",
      unavailableReason: "plugin 'queue-bullmq' was uninstalled",
    });
  });

  it("testConnection returns the manager's result without saving", async () => {
    const context = createMockRpcContext({
      user: mockUser,
      queueManager: mockManager,
    });
    const result = await call(
      router.testConnection,
      { pluginId: "memory", config: {} },
      { context },
    );
    expect(result).toEqual({ ok: true, message: "ready", durationMs: 3 });
    expect(mockManager.testBackend).toHaveBeenCalledWith({
      pluginId: "memory",
      config: {},
    });
  });

  it("testConnection answers NOT_FOUND for an unknown backend", async () => {
    const context = createMockRpcContext({
      user: mockUser,
      queueManager: mockManager,
    });
    await expect(
      call(router.testConnection, { pluginId: "nope", config: {} }, { context }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("getConfiguration returns redacted config", async () => {
    const context = createMockRpcContext({
      user: mockUser,
      queueManager: mockManager,
    });

    const result = await call(router.getConfiguration, undefined, { context });
    expect(result.pluginId).toBe("memory");
    expect(result.config).toEqual({ concurrency: 10 });
    expect(mockManager.getConfigView).toHaveBeenCalledWith({
      pluginId: "memory",
    });
  });

  it("updateConfiguration updates active plugin", async () => {
    const context = createMockRpcContext({
      user: mockUser,
      queueManager: mockManager,
    });

    const result = await call(
      router.updateConfiguration,
      { pluginId: "memory", config: {} },
      { context }
    );
    expect(result.pluginId).toBe("memory");
    expect(mockManager.setActiveBackend).toHaveBeenCalledWith({
      pluginId: "memory",
      config: {},
    });
  });

  describe("Queue Stats", () => {
    it("getStats returns aggregated stats from QueueManager", async () => {
      const context = createMockRpcContext({
        user: mockUser,
        queueManager: mockManager,
      });

      const result = await call(router.getStats, undefined, { context });
      expect(result.pending).toBe(50);
      expect(result.processing).toBe(5);
      expect(result.completed).toBe(100);
      expect(result.failed).toBe(2);
      expect(result.skipped).toMatchObject([
        { label: "Alert the people on call", count: 3 },
      ]);
      expect(mockManager.getAggregatedStats).toHaveBeenCalled();
    });
  });

  describe("Queue Lag Status", () => {
    it("getLagStatus returns 'none' severity when pending is below warning threshold", async () => {
      const lowPendingManager = {
        ...mockManager,
        getAggregatedStats: mock(() => Promise.resolve({ pending: 50 })),
      };
      const context = createMockRpcContext({
        user: mockUser,
        queueManager: lowPendingManager,
      });

      const result = await call(router.getLagStatus, undefined, { context });
      expect(result.severity).toBe("none");
      expect(result.pending).toBe(50);
      expect(result.thresholds.warningThreshold).toBe(100);
      expect(result.thresholds.criticalThreshold).toBe(500);
    });

    it("getLagStatus returns 'warning' severity when pending exceeds warning threshold", async () => {
      const warningPendingManager = {
        ...mockManager,
        getAggregatedStats: mock(() => Promise.resolve({ pending: 150 })),
      };
      const context = createMockRpcContext({
        user: mockUser,
        queueManager: warningPendingManager,
      });

      const result = await call(router.getLagStatus, undefined, { context });
      expect(result.severity).toBe("warning");
      expect(result.pending).toBe(150);
    });

    it("getLagStatus returns 'critical' severity when pending exceeds critical threshold", async () => {
      const criticalPendingManager = {
        ...mockManager,
        getAggregatedStats: mock(() => Promise.resolve({ pending: 600 })),
      };
      const context = createMockRpcContext({
        user: mockUser,
        queueManager: criticalPendingManager,
      });

      const result = await call(router.getLagStatus, undefined, { context });
      expect(result.severity).toBe("critical");
      expect(result.pending).toBe(600);
    });

    it("getLagStatus uses custom thresholds from config", async () => {
      const customSettings: any = {
        ...mockSettings,
        get: mock(() =>
          Promise.resolve({
            warningThreshold: 20,
            criticalThreshold: 50,
          })
        ),
      };
      const customRouter = createQueueRouter({
            settings: customSettings,
      });
      const pendingManager = {
        ...mockManager,
        getAggregatedStats: mock(() => Promise.resolve({ pending: 30 })),
      };
      const context = createMockRpcContext({
        user: mockUser,
        queueManager: pendingManager,
      });

      const result = await call(customRouter.getLagStatus, undefined, {
        context,
      });
      expect(result.severity).toBe("warning");
      expect(result.thresholds.warningThreshold).toBe(20);
      expect(result.thresholds.criticalThreshold).toBe(50);
    });
  });

  describe("Update Lag Thresholds", () => {
    it("updateLagThresholds stores new thresholds", async () => {
      const context = createMockRpcContext({
        user: mockUser,
      });

      const result = await call(
        router.updateLagThresholds,
        { warningThreshold: 200, criticalThreshold: 1000 },
        { context }
      );

      expect(result.warningThreshold).toBe(200);
      expect(result.criticalThreshold).toBe(1000);
      expect(mockSettings.set).toHaveBeenCalled();
    });

    it("naming one threshold keeps the one the caller left out", async () => {
      const set = mock(() => Promise.resolve());
      const stored = { warningThreshold: 120, criticalThreshold: 900 };
      const partialRouter = createQueueRouter({
        settings: { ...mockSettings, get: mock(() => Promise.resolve(stored)), set } as never,
      });
      const result = await call(
        partialRouter.updateLagThresholds,
        { warningThreshold: 150 },
        { context: createMockRpcContext({ user: mockUser }) },
      );
      expect(result).toEqual({ warningThreshold: 150, criticalThreshold: 900 });
      expect(set).toHaveBeenCalledWith({
        def: expect.anything(),
        value: { warningThreshold: 150, criticalThreshold: 900 },
      });
    });

    it("updateLagThresholds rejects if warning >= critical", async () => {
      const context = createMockRpcContext({
        user: mockUser,
      });

      await expect(
        call(
          router.updateLagThresholds,
          { warningThreshold: 500, criticalThreshold: 100 },
          { context }
        )
      ).rejects.toThrow(
        "The warning number must be lower than the critical number."
      );
    });
  });
});
