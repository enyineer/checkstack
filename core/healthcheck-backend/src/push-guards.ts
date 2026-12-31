import { ORPCError } from "@orpc/server";
import {
  isPushStrategy,
  type HealthCheckStrategy,
} from "@checkstack/healthcheck-backend-api";

/** Why a push check cannot be assigned to satellites (shown to the user). */
export const PUSH_SATELLITE_MESSAGE =
  "Push checks cannot run on satellites: the monitored job calls Checkstack itself, so there is nothing for a satellite to probe. Remove the satellites from this assignment.";

/**
 * Reject a satellite assignment of a push check. UI and API share this rule:
 * the editor hides the location picker for a push check, and every write path
 * (associate, create-and-assign, check defaults) refuses a satellite list with
 * a clear BAD_REQUEST. A missing strategy (an unregistered id) is not decided
 * here: it keeps its existing "strategy not found" handling.
 */
export function assertNoSatellitesForPush({
  strategy,
  satelliteIds,
}: {
  strategy: Pick<HealthCheckStrategy, "capabilities"> | undefined;
  satelliteIds: readonly string[] | null | undefined;
}): void {
  if (!isPushStrategy({ strategy })) return;
  if (!satelliteIds || satelliteIds.length === 0) return;
  throw new ORPCError("BAD_REQUEST", { message: PUSH_SATELLITE_MESSAGE });
}
