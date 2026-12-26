import { ORPCError } from "@orpc/server";
import { readinessText, type SatelliteStrategyReadinessMap } from "@checkstack/satellite-common";

/** What the satellite plugin reports for the given satellites (S2S read). */
export type SatelliteReadinessReader = (
  satelliteIds: readonly string[],
) => Promise<
  ReadonlyArray<{
    id: string;
    name: string;
    strategyReadiness: Readonly<SatelliteStrategyReadinessMap>;
  }>
>;

/** One satellite that reported it cannot run the strategy. */
export interface UnreadySatellite {
  id: string;
  name: string;
  /** Why, with the satellite named: "EU West has no browser installed." */
  reason: string;
}

/**
 * The satellites among `satelliteIds` that REPORTED the strategy as not ready.
 * Only an explicit `ready: false` counts: a satellite that never reported (an
 * older agent, one that has not connected yet) or whose strategy declares no
 * readiness is not refused, because "unknown" must not block an assignment.
 * Pure, so the rule is tested without a database.
 */
export function findUnreadySatellites({
  strategyId,
  satellites,
}: {
  strategyId: string;
  satellites: Awaited<ReturnType<SatelliteReadinessReader>>;
}): UnreadySatellite[] {
  const unready: UnreadySatellite[] = [];
  for (const satellite of satellites) {
    const verdict = satellite.strategyReadiness[strategyId];
    if (verdict?.ready === false) {
      unready.push({
        id: satellite.id,
        name: satellite.name,
        reason: readinessText({ location: satellite.name, verdict }),
      });
    }
  }
  return unready;
}

/** The message naming each satellite and why it cannot run the check. */
export function describeUnreadySatellites({
  unready,
}: {
  unready: ReadonlyArray<UnreadySatellite>;
}): string {
  const next = unready.length === 1 ? "Choose another satellite." : "Choose other satellites.";
  return [...unready.map((satellite) => satellite.reason), next].join(" ");
}

/**
 * Refuse (BAD_REQUEST) an assignment or test run that targets a satellite which
 * reported it cannot run the strategy, so the user learns it when they save
 * rather than from a run that fails later. A no-op without satellites or
 * without a reader (tests, a core without the satellite plugin).
 */
export async function assertSatellitesCanRun({
  strategyId,
  satelliteIds,
  readSatellites,
}: {
  strategyId: string;
  satelliteIds: readonly string[] | undefined;
  readSatellites: SatelliteReadinessReader | undefined;
}): Promise<void> {
  if (!satelliteIds || satelliteIds.length === 0 || !readSatellites) return;
  const satellites = await readSatellites(satelliteIds);
  const unready = findUnreadySatellites({ strategyId, satellites });
  if (unready.length === 0) return;
  throw new ORPCError("BAD_REQUEST", {
    message: describeUnreadySatellites({ unready }),
  });
}
