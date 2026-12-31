import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the in-memory cache backend: the single source of truth for its
 * plugin id and display name, shared with `@checkstack/cache-memory-backend`.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "cache-memory",
  title: "In-memory cache",
});
