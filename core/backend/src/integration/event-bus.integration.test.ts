import { z } from "zod";
import { describe, it, expect, beforeEach } from "bun:test";
import { EventBus } from "../services/event-bus";
import { defineHook } from "@checkstack/backend-api";
import {
  createMockLogger,
  createMockQueueManager,
} from "@checkstack/test-utils-backend";
import type { Logger } from "@checkstack/backend-api";
import type { QueueManager } from "@checkstack/queue-api";

describe("EventBus Integration Tests", () => {
  let eventBus: EventBus;
  let mockQueueManager: QueueManager;
  let mockLogger: Logger;

  beforeEach(() => {
    mockQueueManager = createMockQueueManager();
    mockLogger = createMockLogger();
    eventBus = new EventBus(mockQueueManager, mockLogger);
  });

  describe("Access Rule Sync Scenario", () => {
    it("should sync access rules across plugins using work-queue mode", async () => {
      // Simulate the accessRulesRegistered hook
      const accessRulesRegistered = defineHook({ plugin: { pluginId: "core" }, id: "accessRulesRegistered", payload: z.custom<{
        pluginId: string;
        accessRules: Array<{ id: string; description?: string }>;
      }>() });

      const syncedAccessRules: Array<{ id: string; description?: string }> = [];

      // Auth-backend subscribes to sync access rules (work-queue mode)
      await eventBus.subscribe({
        pluginId: "auth-backend",
        hook: accessRulesRegistered,
        listener: async ({ accessRules }) => {
          // Simulate DB sync
          syncedAccessRules.push(...accessRules);
        },
        options: {
          mode: "work-queue",
          workerGroup: "access-rule-db-sync", staleAfterSeconds: "never",
          maxRetries: 3,
        },
      });

      // Emit access rule registration events from different plugins
      await eventBus.emit({
        hook: accessRulesRegistered,
        payload: {
          pluginId: "catalog",
          accessRules: [
            { id: "catalog-backend.read", description: "Read catalog" },
            { id: "catalog-backend.manage", description: "Manage catalog" },
          ],
        },
      });

      await eventBus.emit({
        hook: accessRulesRegistered,
        payload: {
          pluginId: "queue",
          accessRules: [
            { id: "queue-backend.read", description: "Read queue" },
            { id: "queue-backend.manage", description: "Manage queue" },
          ],
        },
      });

      // Wait for async processing
      await new Promise((resolve) => setTimeout(resolve, 100));

      // All access rules should be synced
      expect(syncedAccessRules.length).toBe(4);
      expect(syncedAccessRules.map((p) => p.id)).toContain(
        "catalog-backend.read"
      );
      expect(syncedAccessRules.map((p) => p.id)).toContain(
        "catalog-backend.manage"
      );
      expect(syncedAccessRules.map((p) => p.id)).toContain(
        "queue-backend.read"
      );
      expect(syncedAccessRules.map((p) => p.id)).toContain(
        "queue-backend.manage"
      );
    });

    it("should distribute jobs across instances in work-queue mode", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "hook", payload: z.custom<{ data: string }>() });

      let instance1Count = 0;
      let instance2Count = 0;

      // Simulate two different backend instances (different plugin IDs)
      // Both use same workerGroup name but get namespaced differently
      await eventBus.subscribe({
        pluginId: "plugin-instance-1",
        hook: testHook,
        listener: async () => {
          instance1Count++;
        },
        options: {
          mode: "work-queue",
          workerGroup: "sync", staleAfterSeconds: "never",
        },
      });

      await eventBus.subscribe({
        pluginId: "plugin-instance-2",
        hook: testHook,
        listener: async () => {
          instance2Count++;
        },
        options: {
          mode: "work-queue",
          workerGroup: "sync", staleAfterSeconds: "never",
        },
      });

      // Emit multiple events
      await eventBus.emit({ hook: testHook, payload: { data: "test1" } });
      await eventBus.emit({ hook: testHook, payload: { data: "test2" } });
      await eventBus.emit({ hook: testHook, payload: { data: "test3" } });

      await new Promise((resolve) => setTimeout(resolve, 100));

      // Both instances should process jobs (different namespaces due to different plugin IDs)
      const total = instance1Count + instance2Count;
      expect(total).toBe(6); // Each instance gets all 3 jobs (different namespaces)

      // Each instance should have processed the jobs
      expect(instance1Count).toBe(3);
      expect(instance2Count).toBe(3);
    });
  });

  describe("Broadcast Scenario", () => {
    it("should notify all plugin instances in broadcast mode", async () => {
      const configUpdated = defineHook({ plugin: { pluginId: "core" }, id: "configUpdated", payload: z.custom<{ key: string; value: string }>() });

      const plugin1Notifications: string[] = [];
      const plugin2Notifications: string[] = [];

      // Multiple plugins subscribe to config updates
      await eventBus.subscribe({
        pluginId: "plugin-1",
        hook: configUpdated,
        listener: async ({ key }) => {
          plugin1Notifications.push(key);
        },
        options: { mode: "broadcast" },
      });

      await eventBus.subscribe({
        pluginId: "plugin-2",
        hook: configUpdated,
        listener: async ({ key }) => {
          plugin2Notifications.push(key);
        },
        options: { mode: "broadcast" },
      });

      // Emit config update
      await eventBus.emit({
        hook: configUpdated,
        payload: {
          key: "database.url",
          value: "postgresql://localhost",
        },
      });

      await new Promise((resolve) => setTimeout(resolve, 50));

      // Both plugins should receive the notification
      expect(plugin1Notifications).toContain("database.url");
      expect(plugin2Notifications).toContain("database.url");
    });
  });

  describe("Mixed Mode Scenario", () => {
    it("should handle both broadcast and work-queue for same hook", async () => {
      const dataProcessed = defineHook({ plugin: { pluginId: "data" }, id: "processed", payload: z.custom<{ id: string }>() });

      const broadcastNotifications: string[] = [];
      const workQueueProcessed: string[] = [];

      // Broadcast subscriber (logging/monitoring)
      await eventBus.subscribe({
        pluginId: "logger-plugin",
        hook: dataProcessed,
        listener: async ({ id }) => {
          broadcastNotifications.push(`logged-${id}`);
        },
        options: { mode: "broadcast" },
      });

      // Work-queue subscribers (actual processing - only one should handle)
      await eventBus.subscribe({
        pluginId: "processor-plugin",
        hook: dataProcessed,
        listener: async ({ id }) => {
          workQueueProcessed.push(`processed-${id}`);
        },
        options: {
          mode: "work-queue",
          workerGroup: "processor", staleAfterSeconds: "never",
        },
      });

      // Different work-queue subscriber with different group
      await eventBus.subscribe({
        pluginId: "archiver-plugin",
        hook: dataProcessed,
        listener: async ({ id }) => {
          workQueueProcessed.push(`archived-${id}`);
        },
        options: {
          mode: "work-queue",
          workerGroup: "archiver", staleAfterSeconds: "never",
        },
      });

      // Emit event
      await eventBus.emit({ hook: dataProcessed, payload: { id: "data-123" } });

      await new Promise((resolve) => setTimeout(resolve, 100));

      // Broadcast should always receive
      expect(broadcastNotifications).toContain("logged-data-123");

      // Work-queue should process (both groups should handle it)
      expect(workQueueProcessed).toContain("processed-data-123");
      expect(workQueueProcessed).toContain("archived-data-123");
      expect(workQueueProcessed.length).toBe(2);
    });
  });

  describe("Error Resilience", () => {
    it("should continue processing other listeners if one fails", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "hook", payload: z.custom<{ value: number }>() });

      const successful: number[] = [];

      // First listener fails
      await eventBus.subscribe({
        pluginId: "plugin-1",
        hook: testHook,
        listener: async () => {
          throw new Error("Simulated failure");
        },
        options: { mode: "broadcast" },
      });

      // Second listener succeeds
      await eventBus.subscribe({
        pluginId: "plugin-2",
        hook: testHook,
        listener: async ({ value }) => {
          successful.push(value);
        },
        options: { mode: "broadcast" },
      });

      // Third listener succeeds
      await eventBus.subscribe({
        pluginId: "plugin-3",
        hook: testHook,
        listener: async ({ value }) => {
          successful.push(value * 2);
        },
        options: { mode: "broadcast" },
      });

      await eventBus.emit({ hook: testHook, payload: { value: 10 } });

      await new Promise((resolve) => setTimeout(resolve, 100));

      // Despite first listener failing, others should succeed
      expect(successful).toContain(10);
      expect(successful).toContain(20);
      expect(mockLogger.error).toHaveBeenCalled();
    });
  });

  describe("Lifecycle", () => {
    it("should properly clean up on shutdown", async () => {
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

      // Should log shutdown
      expect(mockLogger.info).toHaveBeenCalledWith("EventBus shut down");
    });

    it("should allow unsubscribe and re-subscribe with same workerGroup", async () => {
      const testHook = defineHook({ plugin: { pluginId: "test" }, id: "hook", payload: z.custom<{ value: number }>() });
      const values: number[] = [];

      // Subscribe
      const unsub = await eventBus.subscribe({
        pluginId: "test-plugin",
        hook: testHook,
        listener: async ({ value }) => {
          values.push(value);
        },
        options: {
          mode: "work-queue",
          workerGroup: "processor", staleAfterSeconds: "never",
        },
      });

      await eventBus.emit({ hook: testHook, payload: { value: 1 } });
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(values).toContain(1);

      // Unsubscribe
      await unsub();

      // Re-subscribe with same workerGroup (should work)
      await eventBus.subscribe({
        pluginId: "test-plugin",
        hook: testHook,
        listener: async ({ value }) => {
          values.push(value * 10);
        },
        options: {
          mode: "work-queue",
          workerGroup: "processor", staleAfterSeconds: "never", // Same name OK after unsubscribe
        },
      });

      await eventBus.emit({ hook: testHook, payload: { value: 2 } });
      await new Promise((resolve) => setTimeout(resolve, 50));

      // First value from first subscription, second value from second subscription
      expect(values).toContain(1);
      expect(values).toContain(20); // 2 * 10
    });
  });
});
