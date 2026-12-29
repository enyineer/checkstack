import { pluginMetadata } from "./plugin-metadata";
import { z } from "zod";
import { defineHook } from "@checkstack/common";
import { AchievementTypeSchema } from "./schemas";

/**
 * Public SLO hooks for cross-plugin communication: other plugins subscribe to
 * react to SLO events, and both are registered as automation triggers.
 * Defined here (a hook is data: id + payload schema) so the emitter
 * (`slo-backend`) and every consumer share ONE definition.
 */
export const sloAchievementUnlockedPayloadSchema = z.object({
  systemId: z.string(),
  achievement: AchievementTypeSchema,
});
export type SloAchievementUnlockedPayload = z.infer<
  typeof sloAchievementUnlockedPayloadSchema
>;

export const sloWeeklyDigestGeneratedPayloadSchema = z.object({
  totalObjectives: z.number(),
  breachingCount: z.number(),
  atRiskCount: z.number(),
  healthyCount: z.number(),
  topPerformers: z.array(
    z.object({
      systemId: z.string().optional(),
      objectiveId: z.string().optional(),
      systemName: z.string(),
      availability: z.number(),
      streakDays: z.number(),
    }),
  ),
  worstPerformers: z.array(
    z.object({
      systemId: z.string().optional(),
      objectiveId: z.string().optional(),
      systemName: z.string(),
      availability: z.number(),
      budgetRemainingPercent: z.number(),
    }),
  ),
});
export type SloWeeklyDigestGeneratedPayload = z.infer<
  typeof sloWeeklyDigestGeneratedPayloadSchema
>;

export const sloHooks = {
  /** Emitted when a system unlocks a new reliability achievement. */
  achievementUnlocked: defineHook({
    plugin: pluginMetadata,
    id: "achievement.unlocked",
    version: 1,
    description: "A system unlocked a new reliability achievement.",
    payload: sloAchievementUnlockedPayloadSchema,
  }),

  /**
   * Emitted weekly with a summary of SLO performance across all systems.
   * Delivered through configured notification channels (Slack, Teams, etc.).
   */
  weeklyDigestGenerated: defineHook({
    plugin: pluginMetadata,
    id: "weekly-digest.generated",
    version: 1,
    description:
      "The weekly SLO digest was generated: a summary of objective health across all systems.",
    payload: sloWeeklyDigestGeneratedPayloadSchema,
    legacyIds: ["slo.weekly.digest"],
  }),
} as const;
