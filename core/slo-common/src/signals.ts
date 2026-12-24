import { resolveRoute } from "@checkstack/common";
import type { SystemSignal } from "@checkstack/triage-common";
import { sloAccess } from "./access";
import { sloRoutes } from "./routes";
import type { SloObjective, SloStatus } from "./schemas";
import { describeSloResult } from "./describe";
import { SLO_TIER_LABEL, classifySloStatus } from "./status-kind";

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
 *
 * An SLO never makes its system Down: it looks back over days, so a missed one
 * says "up less often than promised", not "does not work now". That is
 * Degraded. The `error` tone keeps a missed SLO above one that is at risk.
 */
export function deriveSloSignal({
  objective,
  status,
}: SloSignalRow): SystemSignal | null {
  const tier = classifySloStatus(status);
  if (tier === "healthy") return null;

  return {
    source: SLO_SIGNAL_SOURCE_ID,
    tone: tier === "breaching" ? "error" : "warn",
    status: "degraded",
    label: SLO_TIER_LABEL[tier],
    detail: describeSloResult({
      ...status,
      target: objective.target,
      windowDays: objective.windowDays,
      healthCheckConfigurationId: objective.healthCheckConfigurationId,
      tier,
    }),
    href: resolveRoute(sloRoutes.routes.detail, { sloId: objective.id }),
    // Detail page is read-gated; render as text for users without it.
    accessRule: sloAccess.slo.read,
    iconName: "Target",
  };
}
