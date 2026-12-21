/**
 * Finding a deep-linked run in a paged, newest-first history (HC-29).
 *
 * A link to an older run opens its detail, but the run may sit outside the
 * loaded date range or on a page the list is not showing. The history has no
 * "which page is this run on" call, so the page walks toward it: the runs are
 * ordered by time, which makes a binary search over pages find it in a handful
 * of fetches instead of walking every page.
 */

/** The pages still worth trying (1-based, inclusive). */
export interface RevealState {
  low: number;
  high: number;
}

export type RevealStep =
  /** The run is older than the range: widen the range to include it. */
  | { kind: "widen"; startDate: Date }
  /** Show another page next. */
  | { kind: "goto"; page: number; state: RevealState }
  /** Nothing more to try (the run is filtered out, or not in this list). */
  | { kind: "stop" };

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The next step toward a run that is not on the page being shown.
 * `pageTimes` are the shown page's run times (ms), newest first.
 */
export function nextRevealStep({
  targetTime,
  rangeStart,
  page,
  totalPages,
  pageTimes,
  state,
}: {
  targetTime: number;
  rangeStart: number;
  page: number;
  totalPages: number;
  pageTimes: readonly number[];
  state: RevealState | undefined;
}): RevealStep {
  if (targetTime < rangeStart) {
    return { kind: "widen", startDate: new Date(targetTime - ONE_DAY_MS) };
  }
  const newest = pageTimes[0];
  const oldest = pageTimes.at(-1);
  if (newest === undefined || oldest === undefined) return { kind: "stop" };

  const current = state ?? { low: 1, high: totalPages };
  let { low, high } = current;
  if (targetTime > newest) {
    high = page - 1;
  } else if (targetTime < oldest) {
    low = page + 1;
  } else {
    // Inside this page's time span yet absent: a filter hides it.
    return { kind: "stop" };
  }
  if (low > high) return { kind: "stop" };
  const next = Math.floor((low + high) / 2);
  if (next === page) return { kind: "stop" };
  return { kind: "goto", page: next, state: { low, high } };
}
