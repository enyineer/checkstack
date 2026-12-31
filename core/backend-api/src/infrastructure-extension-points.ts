import type { CachePlugin } from "@checkstack/cache-api";
import type { QueuePlugin } from "@checkstack/queue-api";
import { coreServices } from "./core-services";
import { createExtensionPoint } from "./extension-point";

/**
 * Contribute a queue backend: `register(plugin)`. The backend's `id` is stored
 * as the active-backend pointer, so a registered id never changes.
 *
 * A backend registers from `init`, and the queue manager is only usable once
 * the backends exist, so declare the contribution on `registerInit`
 * (`contributes: [queueBackendExtensionPoint]`): the host then initializes the
 * contributor before every plugin that depends on `coreServices.queueManager`.
 * The host REFUSES a contribution from a plugin that did not declare it (its
 * boot fails with a message naming the missing declaration), so the ordering
 * cannot be forgotten silently.
 */
export interface QueueBackendExtensionPoint {
  register(plugin: QueuePlugin<unknown>): void;
}

/**
 * Register a queue backend (in-memory, BullMQ, ...) that the queue manager
 * can select.
 */
export const queueBackendExtensionPoint =
  createExtensionPoint<QueueBackendExtensionPoint>({
    plugin: { pluginId: "queue" },
    id: "backend",
    contributions: { register: { ids: "legacy", boundedConfigs: ["config"] } },
    description: "Register a queue backend (in-memory, BullMQ, ...) that the queue manager can select.",
    since: "1.0.0",
    initBeforeConsumersOf: [coreServices.queueManager],
  });

/**
 * Contribute a cache backend: `register(plugin)`. Same contract as
 * {@link queueBackendExtensionPoint}: declare `contributes:
 * [cacheBackendExtensionPoint]` on `registerInit` so cache consumers wait for
 * the backend.
 */
export interface CacheBackendExtensionPoint {
  register(plugin: CachePlugin<unknown>): void;
}

/**
 * Register a cache backend (in-memory, Redis, ...) that the cache manager can
 * select.
 */
export const cacheBackendExtensionPoint =
  createExtensionPoint<CacheBackendExtensionPoint>({
    plugin: { pluginId: "cache" },
    id: "backend",
    contributions: { register: { ids: "legacy", boundedConfigs: ["config"] } },
    description: "Register a cache backend (in-memory, Redis, ...) that the cache manager can select.",
    since: "1.0.0",
    initBeforeConsumersOf: [coreServices.cacheManager],
  });
