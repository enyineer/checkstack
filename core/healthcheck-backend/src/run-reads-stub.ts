/**
 * Test stand-in for the history reads of `run-reads.ts`, which are raw queries a
 * builder mock cannot answer (their results and cost are pinned against real
 * Postgres in `run-reads.it.test.ts`). Restore with `mock.restore()`.
 */
import { spyOn } from "bun:test";
import * as runReads from "./run-reads";
import type { RunPair, WindowRun } from "./run-reads";

export interface StubSlice {
  environmentId: string | null;
  sourceId: string | null;
  /** Newest first. */
  runs: Array<Partial<WindowRun> & Pick<WindowRun, "status" | "timestamp">>;
}

function windowOf(runs: StubSlice["runs"], limit: number): WindowRun[] {
  return runs.slice(0, limit).map((run, index) => ({
    id: `run-${index}`,
    environmentId: null,
    sourceLabel: null,
    ...run,
  }));
}

export function stubRunReads({
  slicesOf,
}: {
  slicesOf: (pair: RunPair) => StubSlice[];
}): void {
  spyOn(runReads, "readRunSlices").mockImplementation(async ({ pairs }) =>
    pairs.flatMap((pair) =>
      slicesOf(pair).map(({ environmentId, sourceId, runs }) => ({
        ...pair,
        environmentId,
        sourceId,
        newestAt: runs[0]?.timestamp ?? new Date(0),
        lastHealthyAt: runs.find((run) => run.status === "healthy")?.timestamp ?? null,
      })),
    ),
  );
  spyOn(runReads, "readSliceRuns").mockImplementation(async ({ slices }) =>
    slices.map((wanted) =>
      windowOf(
        slicesOf(wanted).find(
          (slice) =>
            slice.environmentId === wanted.environmentId && slice.sourceId === wanted.sourceId,
        )?.runs ?? [],
        wanted.limit,
      ),
    ),
  );
  spyOn(runReads, "readRecentRuns").mockImplementation(async ({ pairs, limit }) =>
    pairs.map((pair) =>
      windowOf(
        slicesOf(pair)
          .flatMap((slice) => slice.runs)
          .toSorted((a, b) => b.timestamp.getTime() - a.timestamp.getTime()),
        limit,
      ),
    ),
  );
}
