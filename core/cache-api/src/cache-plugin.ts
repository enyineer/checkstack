import type { CacheProvider } from "./cache-provider";
import type { Logger, RegistryDefinition } from "@checkstack/common";

/**
 * What a cache backend declares about itself. The platform and the settings UI
 * decide behaviour (the "per pod, can go stale" warning, whether the runtime
 * panel can show stats) from these flags and NEVER from the backend's id.
 */
export type CacheCapabilities = {
  /**
   * Every replica of the deployment reads and writes the SAME cache (Redis): a
   * delete on one pod is visible on all. `false` means each pod has its own
   * copy, so cross-pod invalidation does not work: single instance only.
   */
  distributed: boolean;
  /** Cached values survive a restart of the process. */
  persistent: boolean;
  /** The provider implements `getStats`. */
  stats: boolean;
  /** The provider implements `listEntries`. */
  listEntries: boolean;
};

/**
 * The inputs of {@link CachePlugin.createProvider}.
 */
export interface CreateProviderArgs<Config> {
  /** The backend's validated stored config. */
  config: Config;
  logger: Logger;
}

/**
 * Plugin interface for cache backend implementations. Each cache backend
 * (in-memory, Redis, etc.) implements this interface and is contributed through
 * the cache backend extension point, from an `init` that declares
 * `contributes: [cacheBackendExtensionPoint]`.
 */
export interface CachePlugin<Config = unknown>
  extends RegistryDefinition<Config, CacheCapabilities> {
  /** Required: the platform decides from these flags, never from the id. */
  capabilities: CacheCapabilities;
  /**
   * `true` on the backend the platform starts with when nothing is stored yet
   * (the in-process one). At most one registered backend may declare it.
   */
  isDefault?: boolean;
  /**
   * Create the CacheProvider for the given config. There is one provider per
   * active backend (unlike queues, which are named).
   */
  createProvider(args: CreateProviderArgs<Config>): CacheProvider;
}
