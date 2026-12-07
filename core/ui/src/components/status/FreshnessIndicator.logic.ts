export type FreshnessMode = "live" | "paused" | "stale";

/** Compact "x ago": "just now", "8s ago", "3m ago", "2h ago", "4d ago". */
export function formatAgo({ from, now }: { from: Date; now: Date }): string {
  const seconds = Math.max(0, Math.round((now.getTime() - from.getTime()) / 1000));
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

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
        ? `Live · updated ${formatAgo({ from: updatedAt, now })}`
        : "Live";
    }
    case "paused": {
      return pausedAt ? `Paused at ${formatTime(pausedAt)}` : "Paused";
    }
    case "stale": {
      return updatedAt
        ? `Stale · updated ${formatAgo({ from: updatedAt, now })}`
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
