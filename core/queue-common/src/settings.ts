import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { queueAccess } from "./access";

/**
 * Settings > Platform > Queue and cache (`/settings/queue-and-cache`). The
 * queue plugin owns the page and its Queue section; the cache plugin
 * contributes the Cache section (`cacheSettingsSection`).
 */
export const queueAndCacheSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "queue-and-cache",
  group: "platform",
  label: "Queue and cache",
  description:
    "Background job queue and shared cache: live state, provider and tuning.",
  icon: "Server",
  routes: { page: "settings", section: "settingsSection" },
  keywords: ["infrastructure", "redis", "bullmq", "workers"],
  order: 0,
  sections: [
    {
      id: "queue",
      label: "Queue",
      description:
        "Live job counts and lag, the queue provider and its concurrency.",
      keywords: ["jobs", "pending", "failed", "lag", "concurrency"],
      gate: { anyRule: [queueAccess.settings.manage] },
      fields: [
        { id: "queue-provider", label: "Queue provider" },
        { id: "lag-thresholds", label: "Lag thresholds" },
      ],
      aiTools: [
        "queue.getStats",
        "queue.getLagStatus",
        "queue.listJobs",
        "queue.getConfiguration",
        "queue.updateConfiguration",
        "queue.updateLagThresholds",
      ],
    },
  ],
});
