import { qualifyId } from "@checkstack/common";
import { pluginMetadata } from "@checkstack/slo-common";

/**
 * Ids of the SLO plugin's automation triggers. Stored automations name them,
 * so these never change. They hold a dot, so they are written with the plugin
 * id: an id with a dot always starts with the plugin that owns it.
 */
export const SLO_TRIGGER_IDS = {
  achievementUnlocked: qualifyId({
    pluginId: pluginMetadata.pluginId,
    localId: "achievement.unlocked",
  }),
  weeklyDigest: qualifyId({
    pluginId: pluginMetadata.pluginId,
    localId: "weekly.digest",
  }),
} as const;
