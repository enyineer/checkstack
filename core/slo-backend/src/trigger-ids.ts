/**
 * Local ids of the SLO plugin's automation triggers (qualified on
 * registration to `slo.<id>`). Stored automations name the qualified ids, so
 * these never change.
 */
export const SLO_TRIGGER_IDS = {
  achievementUnlocked: "achievement.unlocked",
  weeklyDigest: "weekly.digest",
} as const;
