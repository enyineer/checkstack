export { sloCapabilities } from "./capabilities";
export * from "./access";
export { sloContract, SloApi, type SloContract } from "./rpc-contract";
export {
  DependencyExclusionModeSchema,
  AttributionTypeSchema,
  DowntimeSourceSchema,
  AchievementTypeSchema,
  BurnRateThresholdsSchema,
  SloObjectiveSchema,
  SloDowntimeEventSchema,
  SloDailySnapshotSchema,
  SloStreakSchema,
  SloAchievementSchema,
  SloAttributionEntrySchema,
  SloStatusSchema,
  type DependencyExclusionMode,
  type AttributionType,
  type DowntimeSource,
  type AchievementType,
  type BurnRateThresholds,
  type SloObjective,
  type SloDowntimeEvent,
  type SloDailySnapshot,
  type SloStreak,
  type SloAchievement,
  type SloAttributionEntry,
  type SloStatus,
} from "./schemas";
export {
  sloObjectiveForm,
  sloObjectiveEditForm,
  sloObjectiveFormSchema,
  sloObjectiveSummary,
  SLO_SUMMARY_TEMPLATE,
  CreateSloObjectiveInputSchema,
  UpdateSloObjectiveInputSchema,
  SloWindowDaysSchema,
  SLO_MAX_WINDOW_DAYS,
  type SloObjectiveFormValue,
  type CreateSloObjectiveInput,
  type UpdateSloObjectiveInput,
} from "./form";
export * from "./plugin-metadata";
export { sloRoutes } from "./routes";
export {
  deriveSloSignal,
  deriveSloSignals,
  SLO_SIGNAL_SOURCE_ID,
  SLO_AT_RISK_BUDGET_PERCENT,
  type SloSignalRow,
} from "./signals";

// =============================================================================
// REALTIME SIGNALS
// =============================================================================

import { createSignal } from "@checkstack/signal-common";
import { sloAccess as sloSignalAccess } from "./access";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Broadcast when an SLO's status changes (budget consumed, breach started/ended).
 * Frontend components can refetch SLO data for the affected system.
 */
export const SLO_STATUS_CHANGED = createSignal({
  pluginMetadata,
  // Anonymous sockets get it only when the Anonymous role holds this rule.
  accessRule: sloSignalAccess.slo.read,
  event: "status.changed",
  scope: "plugin",
  payloadSchema: z.object({
    systemId: z.string(),
    objectiveId: z.string(),
    budgetRemainingPercent: z.number(),
    isBreaching: z.boolean(),
  }),
});

export * from "./dashboard-data-source";
export * from "./slo-objectives-frame";
export * from "./status-kind";
export * from "./tour";
export {
  SLO_DIGEST_RESOURCE,
  sloDigestTarget,
  sloDigestAlertType,
  sloDigestCollapseKey,
  sloBreachAlertType,
  sloBreachCollapseKey,
  createSloDigestSubject,
  type SloDigestResource,
} from "./notifications";
export * from "./problems";
