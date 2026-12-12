import { describe, expect, it, mock } from "bun:test";
import { WALL_PROBE_RETENTION_MS, runTriageSweep } from "./sweep";

const NOW = new Date("2026-12-08T12:00:00Z");

describe("runTriageSweep", () => {
  it("cleans stale shared state and purges probe windows older than the retention", async () => {
    const sweepStaleState = mock(async () => ({ snoozes: 3, acks: 2 }));
    const purgeBefore = mock(async () => 5);

    const result = await runTriageSweep({
      service: { sweepStaleState },
      probes: { purgeBefore },
      now: NOW,
    });

    expect(result).toEqual({ snoozes: 3, acks: 2, probes: 5 });
    expect(sweepStaleState).toHaveBeenCalledTimes(1);
    expect(purgeBefore).toHaveBeenCalledWith({
      before: new Date(NOW.getTime() - WALL_PROBE_RETENTION_MS),
    });
  });
});
