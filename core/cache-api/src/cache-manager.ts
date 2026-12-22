import type { ConnectionTestResult } from "@checkstack/common";
import type { CacheProvider } from "./cache-provider";
import type { CachePlugin } from "./cache-plugin";

/**
 * Where the active cache backend stands.
 *
 * - `"active"`: its plugin is installed and its provider serves.
 * - `"unavailable"`: the stored active backend's plugin is not installed (never
 *   was, or was uninstalled). Reads miss and writes are dropped until a backend
 *   is installed or another one is activated.
 */
export type CacheActiveState =
  | { status: "active"; pluginId: string }
  | { status: "unavailable"; pluginId: string; reason: string };

/**
 * CacheManager handles cache provider lifecycle and backend switching.
 *
 * Simpler than QueueManager — no proxy pattern needed since cache is stateless key/value.
 * The active provider is replaced atomically on backend switch.
 */
export interface CacheManager {
  /**
   * Get the currently active CacheProvider.
   * Returns a singleton provider for the active backend.
   */
  getProvider(): CacheProvider;

  /**
   * Get the currently active cache plugin ID.
   */
  getActivePlugin(): string;

  /** Every cache backend registered on this instance. */
  getPlugins(): CachePlugin<unknown>[];

  /** One registered cache backend by its id. */
  getPlugin(id: string): CachePlugin<unknown> | undefined;

  /**
   * Get the currently active cache plugin configuration.
   */
  getActiveConfig(): unknown;

  /**
   * The stored configuration of a backend for a settings form: without its
   * secrets, plus the ones that hold a value (dotted paths). Empty when none was
   * saved. A secret left blank in {@link setActiveBackend} or
   * {@link testBackend} keeps the stored one.
   */
  getConfigView(args: { pluginId: string }): Promise<{
    config: Record<string, unknown>;
    storedSecretFields: string[];
  }>;

  /**
   * Switch to a different cache backend.
   * The old provider is shut down and replaced with a new one.
   *
   * @throws Error if connection test fails
   */
  setActiveBackend(args: { pluginId: string; config: unknown }): Promise<void>;

  /**
   * Test a backend's connection with a candidate config WITHOUT activating it.
   * Always answers with a result (a failure is `ok: false`).
   */
  testBackend(args: {
    pluginId: string;
    config: unknown;
  }): Promise<ConnectionTestResult>;

  /**
   * Where the active backend stands. `"unavailable"` after its plugin was
   * uninstalled: reads miss and writes are dropped (a cache may always be
   * empty) and the manager says so instead of silently serving a dead backend.
   */
  getActiveState(): CacheActiveState;

  /**
   * Gracefully shutdown the active cache provider.
   */
  shutdown(): Promise<void>;
}
