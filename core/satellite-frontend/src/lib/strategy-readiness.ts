import { unknownDefinitionLabel } from "@checkstack/frontend-api";
import type { SatelliteStrategyReadinessMap } from "@checkstack/satellite-common";

/** One check type a satellite reported it cannot run. */
export interface UnreadyStrategy {
  id: string;
  /** The check type's display name; "Unknown check type" when the agent sent none (never the id). */
  label: string;
  reason: string;
}

/**
 * The check types a satellite reported it CANNOT run (for example Browser on a
 * host without Chromium), ordered by label. A satellite that never reported
 * (an older agent) yields none: unknown is not "cannot run".
 */
export function unreadyStrategies({
  strategyReadiness,
}: {
  strategyReadiness: SatelliteStrategyReadinessMap;
}): UnreadyStrategy[] {
  const unready: UnreadyStrategy[] = [];
  for (const [id, verdict] of Object.entries(strategyReadiness)) {
    if (verdict.ready) continue;
    unready.push({ id, label: verdict.label ?? unknownDefinitionLabel({ noun: "check type" }), reason: verdict.reason });
  }
  return unready.toSorted((a, b) => a.label.localeCompare(b.label));
}
