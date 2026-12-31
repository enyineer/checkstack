import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import type { TimeRange } from "@checkstack/common";
import {
  useGlobalScope,
  useGlobalScopeDefaults,
  writeScopeParams,
} from "@checkstack/frontend-api";

/** What a run list shows until somebody picks a range in the top bar. */
const RUNS_DEFAULT_RANGE: TimeRange = { from: "now-7d", to: "now" };

export interface RunsRange {
  startDate: Date;
  /**
   * Absent while the range ends "now": a run that finished after the page was
   * opened, or on a server whose clock is ahead of the browser's, belongs to it.
   */
  endDate?: Date;
  /** The moment the range was last resolved: stable between two refreshes. */
  now: Date;
  /** The range as it was chosen. It stays the same while "now" moves on. */
  key: string;
  /**
   * Start the range early enough to include `startDate`, for a link to a run
   * that is older. The top bar shows the longer range.
   */
  extendTo: (args: { startDate: Date }) => void;
}

/**
 * The time range of the top bar, for a page that lists runs. The route needs
 * `scope: { time: true }`. `onChange` runs when another range is chosen, to go
 * back to the first page; the passing of time is not a change.
 */
export function useRunsRange({ onChange }: { onChange: () => void }): RunsRange {
  const scope = useGlobalScope();
  const [, setParams] = useSearchParams();
  // Kept as a page default, not in the address: a range nobody chose must not
  // follow the person to the next page.
  const [extendedFrom, setExtendedFrom] = useState<string>();
  useGlobalScopeDefaults({
    timeRange: extendedFrom ? { from: extendedFrom, to: "now" } : RUNS_DEFAULT_RANGE,
  });

  const { from, to } = scope.timeRange;
  const explicit = scope.explicit.timeRange;
  const key = `${from}|${to}`;
  // The default arrives a moment after the page: nobody chose that.
  const chosen = explicit ? key : "default";
  const lastChosen = useRef(chosen);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useEffect(() => {
    if (lastChosen.current === chosen) return;
    lastChosen.current = chosen;
    onChangeRef.current();
  }, [chosen]);

  const extendTo = useCallback(
    ({ startDate }: { startDate: Date }) => {
      const start = startDate.toISOString();
      if (!explicit) {
        setExtendedFrom(start);
        return;
      }
      // Replaced, not pushed: Back must not lead to the range without the run.
      setParams(
        (params) => writeScopeParams({ params, patch: { timeRange: { from: start, to } } }),
        { replace: true },
      );
    },
    [explicit, setParams, to],
  );

  return {
    startDate: scope.resolved.start,
    ...(to === "now" ? {} : { endDate: scope.resolved.end }),
    now: scope.now,
    key,
    extendTo,
  };
}

/**
 * Whether a list read with `keepPrevious` waits for something the person asked
 * for (another page, filter or range). `false` while only "now" moved on: the
 * rows then stay as they are until the new ones arrive.
 */
export function useAwaitsAnswer({
  read,
  asked,
}: {
  read: { state: string; isPlaceholderData?: boolean };
  /** Everything the person chose, without the current time. */
  asked: string;
}): boolean {
  const answered = useRef<string | undefined>(undefined);
  const isAnswer = read.state === "ready" && read.isPlaceholderData !== true;
  useEffect(() => {
    if (isAnswer) answered.current = asked;
  }, [isAnswer, asked]);
  if (read.state === "loading") return true;
  return read.isPlaceholderData === true && answered.current !== asked;
}
