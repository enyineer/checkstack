import type {
  CacheCapabilities,
  CachePlugin,
  CacheProvider,
  CreateProviderArgs,
} from "@checkstack/cache-api";
import { z } from "zod";
import { field, Versioned } from "@checkstack/common";
import { InMemoryCache } from "./memory-cache";

const configSchema = z.object({
  maxEntries: field
    .ui(z.number().int().min(1).max(10_000_000), {
      label: "Most entries",
      description: "When the cache is full, the oldest entries make room for new ones.",
    })
    .default(10_000),
  sweepIntervalMs: field
    .duration({
      label: "Remove expired entries every",
      description:
        "Frees memory in the background. 0 turns it off.",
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
    "Entries live in the memory of the server. Needs no setup. Each server has its own.";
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
