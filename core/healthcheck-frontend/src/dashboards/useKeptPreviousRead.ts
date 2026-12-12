import { useRef } from "react";
import type { GatedRead } from "@checkstack/frontend-api";

type ReadyRead<T> = Extract<GatedRead<T>, { state: "ready" }>;

/**
 * PURE: the read to show while a new query key loads. A `loading` read with a
 * previous READY result keeps showing that result (flagged as placeholder
 * data), so a dashboard panel does not flash a spinner on every auto-refresh
 * tick (its query key carries the moving time range). Every other state
 * passes through: an error or a denial is never hidden behind stale data.
 */
export function keptPreviousRead<T>({
  read,
  previous,
}: {
  read: GatedRead<T>;
  previous: ReadyRead<T> | undefined;
}): GatedRead<T> {
  if (read.state !== "loading" || previous === undefined) return read;
  return {
    ...previous,
    refetch: read.refetch,
    isFetching: read.isFetching,
    allowed: read.allowed,
    accessLoading: read.accessLoading,
    isPlaceholderData: true,
  };
}

/**
 * Keep the last READY result of a read on screen while a new key loads (the
 * `keepPreviousData` behaviour for a gated read). See {@link keptPreviousRead}.
 */
export function useKeptPreviousRead<T>(read: GatedRead<T>): GatedRead<T> {
  const previous = useRef<ReadyRead<T> | undefined>(undefined);
  const shown = keptPreviousRead({ read, previous: previous.current });
  if (read.state === "ready") previous.current = read;
  else if (read.state === "error" || read.state === "denied") {
    previous.current = undefined;
  }
  return shown;
}
