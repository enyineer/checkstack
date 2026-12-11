import { accessApiRef, useApi } from "@checkstack/frontend-api";
import type { Gate } from "@checkstack/common";
import { catalogAccess, catalogResourceTypes } from "@checkstack/catalog-common";

interface Verdict {
  allowed: boolean;
  loading: boolean;
}

/**
 * Combine the two ways a caller reaches a system-scoped hub read:
 *
 * - the feature's gate (`{ procedure }` of its query: the global rule, or a
 *   team grant on the feature's own type);
 * - a TEAM grant on THIS system. What is attached to a system (its checks'
 *   status, incidents, SLOs) inherits read from the system, and the backend
 *   authorizes those reads by the parent system. A rule like
 *   `healthcheck.status` is never granted per team, so without this a team that
 *   owns the system saw an empty Checks tab and no Overview card while every
 *   call behind them would have succeeded.
 *
 * A global catalog reader is not let in by the system alone: the global path
 * stays the feature's own rule, exactly as on the backend.
 */
export function hubReadVerdict({
  feature,
  system,
}: {
  feature: Verdict;
  system: { loading: boolean; hasGlobal: boolean; canAccess: boolean } | null;
}): Verdict {
  if (feature.allowed) return { allowed: true, loading: false };
  if (!system) return feature;
  const viaTeam = !system.hasGlobal && system.canAccess;
  if (viaTeam) return { allowed: true, loading: false };
  return { allowed: false, loading: feature.loading || system.loading };
}

/**
 * Team-aware coarse read gate for one hub tab, card or section.
 *
 * The hub's system-scoped reads are authorized per SYSTEM (and the page is only
 * reachable for a readable system), so a caller who reaches the feature through
 * a TEAM (a grant on its resource type, or on this system) must see the tab
 * just like a holder of the global rule. The gate is evaluated with
 * `useGateAccess` (the ONE evaluator, team-aware); a bare `useAccess(rule)`
 * only honoured the global rule and hid those tabs. Pass `systemId` for reads
 * scoped to the system; the per-procedure gate of each query still decides
 * exactly.
 */
export function useHubReadAccess({
  gate,
  systemId,
}: {
  gate: Gate;
  systemId?: string;
}): Verdict {
  const accessApi = useApi(accessApiRef);
  const feature = accessApi.useGateAccess(gate);
  const system = accessApi.useResourceAccess({
    accessRule: catalogAccess.system.read,
    objectType: catalogResourceTypes.system,
    resourceIds: systemId ? [systemId] : [],
    action: "read",
  });
  return hubReadVerdict({
    feature,
    system: systemId
      ? {
          loading: system.loading,
          hasGlobal: system.hasGlobal,
          canAccess: system.canAccess(systemId),
        }
      : null,
  });
}
