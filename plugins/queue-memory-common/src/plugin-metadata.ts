import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the in-memory queue backend: the single source of truth for its
 * plugin id and display name, shared with `@checkstack/queue-memory-backend`.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "queue-memory",
  title: "In-memory queue",
});
