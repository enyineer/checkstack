import type { DashboardUnit } from "@checkstack/dashboards-common";

/** Units offered in the options editors. */
export const UNIT_OPTIONS: ReadonlyArray<{ id: DashboardUnit; label: string }> =
  [
    { id: "none", label: "None" },
    { id: "short", label: "Short (1.2K)" },
    { id: "count", label: "Count" },
    { id: "percent", label: "Percent (0-100)" },
    { id: "ms", label: "Milliseconds" },
    { id: "s", label: "Seconds" },
    { id: "bytes", label: "Bytes" },
    { id: "reqps", label: "Requests/sec" },
  ];

function trimZeros(text: string): string {
  return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
}

function fixed({
  value,
  decimals,
}: {
  value: number;
  decimals: number;
}): string {
  return trimZeros(value.toFixed(decimals));
}

/** Default decimals: fewer as the magnitude grows. */
function autoDecimals(value: number): number {
  const abs = Math.abs(value);
  if (abs === 0) return 0;
  if (abs >= 100) return 0;
  if (abs >= 10) return 1;
  if (abs >= 1) return 2;
  return 3;
}

function scaled({
  value,
  decimals,
  steps,
  base,
}: {
  value: number;
  decimals: number | undefined;
  steps: string[];
  base: number;
}): string {
  let v = value;
  let i = 0;
  while (Math.abs(v) >= base && i < steps.length - 1) {
    v /= base;
    i++;
  }
  return `${fixed({ value: v, decimals: decimals ?? autoDecimals(v) })}${steps[i]}`;
}

function formatDuration({
  ms,
  decimals,
}: {
  ms: number;
  decimals: number | undefined;
}): string {
  const abs = Math.abs(ms);
  if (abs > 0 && abs < 1) {
    return `${fixed({ value: ms * 1000, decimals: decimals ?? 0 })} µs`;
  }
  if (abs < 1000)
    return `${fixed({ value: ms, decimals: decimals ?? autoDecimals(ms) })} ms`;
  if (abs < 60_000) {
    return `${fixed({ value: ms / 1000, decimals: decimals ?? 2 })} s`;
  }
  if (abs < 3_600_000) {
    return `${fixed({ value: ms / 60_000, decimals: decimals ?? 1 })} min`;
  }
  if (abs < 86_400_000) {
    return `${fixed({ value: ms / 3_600_000, decimals: decimals ?? 1 })} h`;
  }
  return `${fixed({ value: ms / 86_400_000, decimals: decimals ?? 1 })} d`;
}

/**
 * Format a numeric value for display in a panel. `null` renders as an en dash
 * so empty cells read as "no data" rather than zero.
 */
export function formatValue({
  value,
  unit,
  decimals,
}: {
  value: number | null | undefined;
  unit?: DashboardUnit;
  decimals?: number;
}): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "–";
  }
  switch (unit ?? "none") {
    case "percent": {
      return `${fixed({ value, decimals: decimals ?? (Math.abs(value) >= 99 ? 2 : 1) })}%`;
    }
    case "ms": {
      return formatDuration({ ms: value, decimals });
    }
    case "s": {
      return formatDuration({ ms: value * 1000, decimals });
    }
    case "bytes": {
      return scaled({
        value,
        decimals,
        steps: [" B", " KB", " MB", " GB", " TB", " PB"],
        base: 1024,
      });
    }
    case "short":
    case "count": {
      return scaled({
        value,
        decimals:
          decimals ??
          (Math.abs(value) < 1000 && Number.isInteger(value) ? 0 : undefined),
        steps: ["", "K", "M", "B", "T"],
        base: 1000,
      });
    }
    case "reqps": {
      return `${scaled({ value, decimals, steps: ["", "K", "M", "B"], base: 1000 })} req/s`;
    }
    case "none": {
      return fixed({ value, decimals: decimals ?? autoDecimals(value) });
    }
    default: {
      return `${fixed({ value, decimals: decimals ?? autoDecimals(value) })} ${unit}`;
    }
  }
}

/** Axis tick time label, coarser for longer ranges. */
export function formatTimeTick({
  t,
  spanMs,
}: {
  t: number;
  spanMs: number;
}): string {
  const d = new Date(t);
  if (spanMs <= 2 * 86_400_000) {
    return d.toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Full timestamp for tooltips. */
export function formatTimestamp(t: number): string {
  return new Date(t).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/** A bucket's time span for tooltips, e.g. "Dec 5, 10:20 - 10:30". */
export function formatTimeSpan({
  from,
  to,
}: {
  from: number;
  to: number;
}): string {
  const start = new Date(from);
  const end = new Date(to);
  const time = (d: Date) =>
    d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  const day = (d: Date) =>
    d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return start.toDateString() === end.toDateString()
    ? `${day(start)}, ${time(start)} - ${time(end)}`
    : `${day(start)} ${time(start)} - ${day(end)} ${time(end)}`;
}
