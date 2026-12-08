import { formatCompactAgo } from "../../formatting/relativeTime";

/** @deprecated Use `formatCompactAgo` (shared formatting helper). */
export { formatCompactAgo as formatAgo } from "../../formatting/relativeTime";

export type FreshnessMode = "live" | "paused" | "stale";

function formatClock(date: Date): string {
  return date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

/** The indicator's text for a mode. */
export function freshnessText({
  mode,
  updatedAt,
  pausedAt,
  now,
  formatTime = formatClock,
}: {
  mode: FreshnessMode;
  updatedAt?: Date;
  pausedAt?: Date;
  now: Date;
  formatTime?: (d: Date) => string;
}): string {
  switch (mode) {
    case "live": {
      return updatedAt
        ? `Live · updated ${formatCompactAgo({ from: updatedAt, now })}`
        : "Live";
    }
    case "paused": {
      return pausedAt ? `Paused at ${formatTime(pausedAt)}` : "Paused";
    }
    case "stale": {
      return updatedAt
        ? `Stale · updated ${formatCompactAgo({ from: updatedAt, now })}`
        : "Stale";
    }
  }
}

/** How often the label needs to re-render: every second for the first minute, then every 10s. */
export function freshnessTickMs({
  updatedAt,
  now,
}: {
  updatedAt?: Date;
  now: Date;
}): number {
  if (!updatedAt) return 10_000;
  return now.getTime() - updatedAt.getTime() < 60_000 ? 1000 : 10_000;
}
