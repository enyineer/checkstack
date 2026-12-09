import { defineSettingsSection } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { cacheAccess } from "./access";

/**
 * Settings > Platform > Queue and cache > Cache, contributed to the queue
 * plugin's `queue-and-cache` page by id.
 */
export const cacheSettingsSection = defineSettingsSection({
  pageId: "queue-and-cache",
  pluginId: pluginMetadata.pluginId,
  section: {
    id: "cache",
    label: "Cache",
    description: "Hit rate and entries of the shared cache, and its provider.",
    keywords: ["redis", "memory", "hit rate", "entries", "evict"],
    gate: { accessRule: cacheAccess.settings.manage },
    fields: [{ id: "cache-provider", label: "Cache provider" }],
    aiTools: [
      "cache.getRuntimeStats",
      "cache.listEntries",
      "cache.getConfiguration",
      "cache.updateConfiguration",
    ],
    order: 1,
  },
});
