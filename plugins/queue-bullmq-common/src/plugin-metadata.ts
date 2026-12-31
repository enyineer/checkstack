import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the BullMQ queue backend: the single source of truth for its
 * plugin id and display name, shared with `@checkstack/queue-bullmq-backend`.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "queue-bullmq",
  title: "BullMQ queue",
});
