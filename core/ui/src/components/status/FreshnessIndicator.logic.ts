import { loadErrorText } from "@checkstack/common";
import { formatClockTime } from "../../formatting/date";
import { formatRelativeTime } from "../../formatting/relativeTime";

export type FreshnessMode = "live" | "paused" | "stale" | "failed";

/** The indicator's text for a mode. */
export function freshnessText({
  mode,
  updatedAt,
  pausedAt,
  now,
  formatTime = (value) => formatClockTime({ value }),
}: {
  mode: FreshnessMode;
  updatedAt?: Date;
  pausedAt?: Date;
  now: Date;
  formatTime?: (d: Date) => string;
}): string {
  switch (mode) {
    case "failed": {
      return loadErrorText({ thing: "some data" });
    }
    case "live": {
      return updatedAt
        ? `Live · updated ${formatRelativeTime(updatedAt, { now })}`
        : "Live";
    }
    case "paused": {
      return pausedAt ? `Paused at ${formatTime(pausedAt)}` : "Paused";
    }
    case "stale": {
      return updatedAt
        ? `Stale · updated ${formatRelativeTime(updatedAt, { now })}`
        : "Stale";
    }
  }
}

/** How often the label re-renders. Its text only changes once a minute. */
export const FRESHNESS_TICK_MS = 15_000;
