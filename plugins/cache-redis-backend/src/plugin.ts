import type {
  CacheCapabilities,
  CachePlugin,
  CacheProvider,
  CreateProviderArgs,
} from "@checkstack/cache-api";
import { z } from "zod";
import { configNumber, field, secret, Versioned } from "@checkstack/common";
import { RedisCache } from "./redis-cache";

const configSchema = z.object({
  host: field
    .text({
      label: "Host",
      description: "The name or address of the Redis server.",
      destination: true,
    })
    .min(1)
    .max(253)
    .default("localhost"),
  port: field
    .ui(configNumber({ "x-destination": true }).int().min(1).max(65_535), {
      label: "Port",
      description: "Usually 6379.",
    })
    .default(6379),
  password: secret()
    .max(4096)
    .optional()
    .describe("Leave empty when Redis needs no password."),
  db: field
    .ui(z.number().int().min(0).max(255), {
      label: "Database number",
      description: "Usually 0.",
      advanced: true,
    })
    .default(0),
});

export type RedisCacheConfigInput = z.infer<typeof configSchema>;

/**
 * Redis cache backend plugin — the DISTRIBUTED cache operators configure for
 * horizontally-scaled (multi-pod) deployments. Every pod shares one Redis, so a
 * write/delete on any pod is visible to all, giving cross-pod cache coherence
 * without application-level broadcast. The default `memory` backend is per-pod
 * and only suitable for a single instance (dev / single-pod).
 */
export class RedisCachePlugin implements CachePlugin<RedisCacheConfigInput> {
  // The persisted active-backend id: never rename.
  id = "redis";
  label = "Redis cache";
  description =
    "Entries live in Redis, and all servers share them. Choose this when you run several servers.";
  icon = "Database" as const;
  capabilities: CacheCapabilities = {
    distributed: true,
    persistent: false,
    // `getStats` answers cluster scope with null figures; listing keys would
    // scan the whole keyspace, so `listEntries` is not implemented.
    stats: true,
    listEntries: false,
  };
  config = new Versioned({ version: 1, schema: configSchema });

  /**
   * @param namespace instance namespace folded into every key so a secondary
   * instance sharing the same Redis cannot collide with the default instance.
   */
  constructor(private readonly namespace: string | undefined) {}

  createProvider({
    config,
    logger,
  }: CreateProviderArgs<RedisCacheConfigInput>): CacheProvider {
    return new RedisCache(
      {
        host: config.host,
        port: config.port,
        password: config.password,
        db: config.db,
        keyPrefix: this.namespace ? `${this.namespace}:cache:` : "cache:",
      },
      logger,
    );
  }
}
