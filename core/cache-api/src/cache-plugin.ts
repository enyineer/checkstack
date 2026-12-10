import type { CacheProvider } from "./cache-provider";
import type { Logger, RegistryDefinition } from "@checkstack/common";

/**
 * Plugin interface for cache backend implementations.
 * Mirrors the QueuePlugin pattern — each cache backend (in-memory, Redis, etc.)
 * implements this interface and is contributed through the cache backend
 * extension point.
 */
export interface CachePlugin<Config = unknown>
  extends RegistryDefinition<Config> {
  /**
   * Create a new CacheProvider instance with the given config.
   * Unlike QueuePlugin.createQueue, there's only one provider per backend (not named instances).
   */
  createProvider(config: Config, logger: Logger): CacheProvider;
}
