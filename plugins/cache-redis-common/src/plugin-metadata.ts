import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the Redis cache backend: the single source of truth for its
 * plugin id and display name, shared with `@checkstack/cache-redis-backend`.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "cache-redis",
  title: "Redis cache",
});
