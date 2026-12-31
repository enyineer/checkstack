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
    "Where background jobs wait and where Checkstack keeps short-lived copies of data.",
  icon: "Server",
  routes: { page: "settings", section: "settingsSection" },
  keywords: ["infrastructure", "redis", "bullmq", "workers"],
  order: 0,
  sections: [
    {
      id: "queue",
      label: "Queue",
      description:
        "How many jobs wait, where they wait and when to warn.",
      keywords: ["jobs", "pending", "failed", "lag", "backlog", "waiting jobs", "concurrency", "provider", "backend"],
      gate: { anyRule: [queueAccess.settings.manage] },
      fields: [
        { id: "queue-provider", label: "Queue type" },
        { id: "lag-thresholds", label: "Waiting jobs" },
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
