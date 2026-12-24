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
    description: "How well the cache works and where it keeps its entries.",
    keywords: ["redis", "memory", "hit rate", "entries", "evict", "provider", "backend"],
    gate: { anyRule: [cacheAccess.settings.manage] },
    fields: [{ id: "cache-provider", label: "Cache type" }],
    aiTools: [
      "cache.getRuntimeStats",
      "cache.listEntries",
      "cache.getConfiguration",
      "cache.updateConfiguration",
    ],
    order: 1,
  },
});
