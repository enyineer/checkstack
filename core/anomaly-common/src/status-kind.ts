/**
 * Porcelain status mappers for this package's domain vocabularies
 * (see `@checkstack/common` `status.ts` and the status-model docs page).
 * Pure and exhaustive: each table is typed against the domain enum, so a
 * new enum value fails to compile until it is mapped.
 */
import type { StatusOrNeutral } from "@checkstack/common";
import type { AnomalyState } from "./schema";

const ANOMALY_STATE_KIND: Readonly<Record<AnomalyState, StatusOrNeutral>> = {
  anomaly: "degraded",
  suspicious: "neutral",
  recovered: "up",
};

/**
 * An anomaly's state (`recovered` shows the up glyph in history only).
 */
export function anomalyStateToKind({ state }: { state: AnomalyState }): StatusOrNeutral {
  return ANOMALY_STATE_KIND[state];
}
