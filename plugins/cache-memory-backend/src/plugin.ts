import type { CachePlugin, CacheProvider } from "@checkstack/cache-api";
import type { Logger } from "@checkstack/backend-api";
import { z } from "zod";
import { Versioned } from "@checkstack/backend-api";
import { InMemoryCache } from "./memory-cache";

const configSchema = z.object({
  maxEntries: z
    .number()
    .int()
    .min(1)
    .max(10_000_000)
    .default(10_000)
    .describe("Maximum number of cache entries before eviction"),
  sweepIntervalMs: z
    .number()
    .int()
    .min(0)
    .max(3_600_000)
    .default(60_000)
    .describe(
      "Interval in ms for background sweep of expired entries. Set to 0 to disable.",
    ),
});

export type InMemoryCacheConfig = z.infer<typeof configSchema>;

export class InMemoryCachePlugin implements CachePlugin<InMemoryCacheConfig> {
  id = "memory";
  label = "In-memory cache";
  description =
    "Simple in-memory cache for development and single-instance deployments";
  config = new Versioned({ version: 1, schema: configSchema });

  createProvider(config: InMemoryCacheConfig, _logger: Logger): CacheProvider {
    return new InMemoryCache(config);
  }
}
