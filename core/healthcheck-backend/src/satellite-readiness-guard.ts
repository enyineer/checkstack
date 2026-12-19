import { ORPCError } from "@orpc/server";

/** What the satellite plugin reports for the given satellites (S2S read). */
export type SatelliteReadinessReader = (
  satelliteIds: readonly string[],
) => Promise<
  ReadonlyArray<{
    id: string;
    name: string;
    strategyReadiness: Readonly<
      Record<
        string,
        { ready: true } | { ready: false; reason: string }
      >
    >;
  }>
>;

/** One satellite that reported it cannot run the strategy. */
export interface UnreadySatellite {
  id: string;
  name: string;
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
        reason: verdict.reason,
      });
    }
  }
  return unready;
}

/** The BAD_REQUEST message naming each satellite and why it cannot run the check. */
export function describeUnreadySatellites({
  strategyLabel,
  unready,
}: {
  strategyLabel: string;
  unready: ReadonlyArray<UnreadySatellite>;
}): string {
  const lines = unready.map(
    (satellite) => `"${satellite.name}": ${satellite.reason}`,
  );
  const head =
    unready.length === 1
      ? `Satellite ${lines[0]}`
      : `These satellites cannot run ${strategyLabel} checks: ${lines.join(" | ")}`;
  return unready.length === 1
    ? `${head} (it cannot run ${strategyLabel} checks; pick another satellite or fix this one).`
    : `${head}. Pick other satellites or fix these.`;
}

/**
 * Refuse (BAD_REQUEST) an assignment or test run that targets a satellite which
 * reported it cannot run the strategy, so the user learns it when they save
 * rather than from a run that fails later. A no-op without satellites or
 * without a reader (tests, a core without the satellite plugin).
 */
export async function assertSatellitesCanRun({
  strategyId,
  strategyLabel,
  satelliteIds,
  readSatellites,
}: {
  strategyId: string;
  strategyLabel: string;
  satelliteIds: readonly string[] | undefined;
  readSatellites: SatelliteReadinessReader | undefined;
}): Promise<void> {
  if (!satelliteIds || satelliteIds.length === 0 || !readSatellites) return;
  const satellites = await readSatellites(satelliteIds);
  const unready = findUnreadySatellites({ strategyId, satellites });
  if (unready.length === 0) return;
  throw new ORPCError("BAD_REQUEST", {
    message: describeUnreadySatellites({ strategyLabel, unready }),
  });
}
