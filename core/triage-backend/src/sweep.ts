import type { WallLinkProbeStore } from "./wall-links";
import type { TriageService } from "./service";

/** Probe windows older than this are dead weight (a window lasts one minute). */
export const WALL_PROBE_RETENTION_MS = 60 * 60_000;

/**
 * One pass of the periodic housekeeping (a recurring queue job, idempotent so
 * a duplicate fire on another pod does no harm):
 * - expired snoozes and acknowledgements that no longer apply, instead of only
 *   cleaning them when somebody happens to read Home;
 * - the per-client wall-link probe counters of past windows.
 */
export async function runTriageSweep({
  service,
  probes,
  now,
}: {
  service: Pick<TriageService, "sweepStaleState">;
  probes: Pick<WallLinkProbeStore, "purgeBefore">;
  now: Date;
}): Promise<{ snoozes: number; acks: number; probes: number }> {
  const state = await service.sweepStaleState();
  const purged = await probes.purgeBefore({
    before: new Date(now.getTime() - WALL_PROBE_RETENTION_MS),
  });
  return { ...state, probes: purged };
}
