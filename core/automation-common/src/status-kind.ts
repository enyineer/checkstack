/**
 * Porcelain status mappers for this package's domain vocabularies
 * (see `@checkstack/common` `status.ts` and the status-model docs page).
 * Pure and exhaustive: each table is typed against the domain enum, so a
 * new enum value fails to compile until it is mapped.
 */
import type { StatusOrNeutral } from "@checkstack/common";
import type { AutomationStatus, RunStatus, StepStatus } from "./schemas";

const RUN_STATUS_KIND: Readonly<Record<RunStatus, StatusOrNeutral>> = {
  success: "up",
  failed: "down",
  waiting: "paused",
  pending: "neutral",
  running: "neutral",
  cancelled: "neutral",
  skipped: "neutral",
};

/**
 * An automation run's status. A waiting run shows the paused glyph;
 * pending / running / cancelled / skipped are words.
 */
export function runStatusToKind({ status }: { status: RunStatus }): StatusOrNeutral {
  return RUN_STATUS_KIND[status];
}

const STEP_STATUS_KIND: Readonly<Record<StepStatus, StatusOrNeutral>> = {
  success: "up",
  failed: "down",
  waiting: "paused",
  pending: "neutral",
  running: "neutral",
  skipped: "neutral",
};

/**
 * An automation step's status (same vocabulary as a run).
 */
export function stepStatusToKind({ status }: { status: StepStatus }): StatusOrNeutral {
  return STEP_STATUS_KIND[status];
}

const AUTOMATION_STATUS_KIND: Readonly<Record<AutomationStatus, StatusOrNeutral>> = {
  enabled: "neutral",
  disabled: "paused",
};

/**
 * Whether an automation is enabled: a disabled automation is paused.
 */
export function automationStatusToKind({ status }: { status: AutomationStatus }): StatusOrNeutral {
  return AUTOMATION_STATUS_KIND[status];
}
