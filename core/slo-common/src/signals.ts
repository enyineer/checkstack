import { countLabel, resolveRoute } from "@checkstack/common";
import type { SystemSignal } from "@checkstack/catalog-common";
import { sloAccess } from "./access";
import { sloRoutes } from "./routes";
import type { SloObjective, SloStatus } from "./schemas";
import { SLO_AT_RISK_BUDGET_PERCENT, SLO_TIER_LABEL } from "./status-kind";

/**
 * Stable source id for SLO-derived signals, used by the backend triage source
 * to attribute SLO problems.
 */
export const SLO_SIGNAL_SOURCE_ID = "slo";

/**
 * One already-fetched SLO objective plus its computed status - the unit the
 * triage source's global query produces.
 */
export interface SloSignalRow {
  objective: SloObjective;
  status: SloStatus;
}

/**
 * Pure deriver: maps a single objective row to a problem {@link SystemSignal},
 * or `null` when the objective is healthy (no signal). Used by the backend
 * triage source.
 */
export function deriveSloSignal({
  objective,
  status,
}: SloSignalRow): SystemSignal | null {
  let tone: SystemSignal["tone"];
  let label: string;
  let kind: SystemSignal["status"];
  if (status.isBreaching) {
    tone = "error";
    kind = "down";
    label = SLO_TIER_LABEL.breaching;
  } else if (status.hasOpenDowntime) {
    tone = "warn";
    kind = "degraded";
    label = SLO_TIER_LABEL.degraded;
  } else if (status.errorBudgetRemainingPercent <= SLO_AT_RISK_BUDGET_PERCENT) {
    tone = "warn";
    kind = "degraded";
    label = SLO_TIER_LABEL["at-risk"];
  } else {
    return null;
  }

  return {
    source: SLO_SIGNAL_SOURCE_ID,
    tone,
    status: kind,
    label,
    detail: `${objective.target}% target over ${countLabel({ count: objective.windowDays, singular: "day" })}`,
    href: resolveRoute(sloRoutes.routes.detail, { sloId: objective.id }),
    // Detail page is read-gated; render as text for users without it.
    accessRule: sloAccess.slo.read,
    iconName: "Target",
  };
}
