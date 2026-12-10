import { defineHook } from "@checkstack/backend-api";
import { AchievementTypeSchema } from "@checkstack/slo-common";
import { z } from "zod";

/**
 * SLO hooks for cross-plugin communication.
 * Other plugins can subscribe to these hooks to react to SLO lifecycle events.
 * Registered as integration events so they flow through configured notification channels.
 */
export const sloHooks = {
  /**
   * Emitted when a system unlocks a new reliability achievement.
   */
  sloAchievementUnlocked: defineHook({
    id: "slo.achievement.unlocked",
    payload: z.object({
      systemId: z.string(),
      achievement: AchievementTypeSchema,
    }),
  }),

  /**
   * Emitted weekly with a summary of SLO performance across all systems.
   * Delivered through configured notification channels (Slack, Teams, etc.).
   */
  sloWeeklyDigest: defineHook({
    id: "slo.weekly.digest",
    payload: z.object({
      totalObjectives: z.number(),
      breachingCount: z.number(),
      atRiskCount: z.number(),
      healthyCount: z.number(),
      topPerformers: z.array(
        z.object({
          systemName: z.string(),
          availability: z.number(),
          streakDays: z.number(),
        }),
      ),
      worstPerformers: z.array(
        z.object({
          systemName: z.string(),
          availability: z.number(),
          budgetRemainingPercent: z.number(),
        }),
      ),
    }),
  }),
} as const;
