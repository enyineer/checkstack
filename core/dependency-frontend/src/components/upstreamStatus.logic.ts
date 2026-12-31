import type { StatusKind } from "@checkstack/common";
import {
  healthStatusToKind,
  type SystemHealthStatus,
} from "@checkstack/healthcheck-common";
import { resolveSystemStatus } from "@checkstack/triage-common";

/**
 * The status the "Depends on" rail shows for one upstream system: the ONE
 * system status model, i.e. the worst of its triage verdict (an open major
 * incident, a breaching SLO, ...) and its measured check health. `null` while
 * neither source has answered (the row then renders without a status).
 */
export function resolveUpstreamStatus({
  health,
  verdict,
}: {
  /** The system's check health; `undefined` = the health read has not answered. */
  health: SystemHealthStatus | undefined;
  /** The triage verdict; `undefined`/`null` = no problem issue (or no answer). */
  verdict: StatusKind | null | undefined;
}): StatusKind | null {
  if (!health && !verdict) return null;
  return resolveSystemStatus({
    issueStatus: verdict ?? null,
    healthStatus: health ? healthStatusToKind({ status: health }) : undefined,
  });
}
