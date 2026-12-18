import type {
  CacheCapabilities,
  CachePlugin,
  CacheProvider,
  CreateProviderArgs,
} from "@checkstack/cache-api";
import { z } from "zod";
import { Versioned } from "@checkstack/backend-api";
import { field } from "@checkstack/common";
import { InMemoryCache } from "./memory-cache";

const configSchema = z.object({
  maxEntries: z
    .number()
    .int()
    .min(1)
    .max(10_000_000)
    .default(10_000)
    .describe("Maximum number of cache entries before eviction"),
  sweepIntervalMs: field
    .duration({
      label: "Sweep interval",
      description:
        "How often expired entries are swept in the background (stored in milliseconds). Set to 0 to disable.",
      storedAs: "ms",
      presets: ["10s", "30s", "1m", "5m"],
      max: "1h",
    })
    .default(60_000),
});

export type InMemoryCacheConfig = z.infer<typeof configSchema>;

export class InMemoryCachePlugin implements CachePlugin<InMemoryCacheConfig> {
  // The persisted active-backend id: never rename.
  id = "memory";
  label = "In-memory cache";
  description =
    "Simple in-memory cache for development and single-instance deployments";
  icon = "MemoryStick" as const;
  /** The backend the platform starts with before anything is configured. */
  isDefault = true;
  capabilities: CacheCapabilities = {
    distributed: false,
    persistent: false,
    stats: true,
    listEntries: true,
  };
  config = new Versioned({ version: 1, schema: configSchema });

  createProvider({
    config,
  }: CreateProviderArgs<InMemoryCacheConfig>): CacheProvider {
    return new InMemoryCache(config);
  }
}
