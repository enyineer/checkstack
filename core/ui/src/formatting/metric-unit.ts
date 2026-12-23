/**
 * Unit-aware value formatting for charts and metric tiles.
 *
 * Health-check result fields carry a free-form `x-chart-unit` ("ms", "%", "s",
 * "MB", "bytes", "/min", "days"...). Naively gluing the unit onto the number
 * yields unreadable axis labels ("125000ms", "3221225472bytes"), so this helper
 * scales time and byte units into a readable magnitude, keeps decimals
 * proportionate to the magnitude, and compacts large unit-less counts.
 *
 * Pure and locale-independent on purpose: chart labels must be stable and
 * testable, and a "1.2K" / "250 ms" style reads the same in every locale.
 */
import { trimCharsEnd } from "@checkstack/common";

/** Options for {@link formatMetricUnitValue}. */
export interface FormatMetricUnitValueOptions {
  /** The raw value, expressed in `unit`. */
  value: number | null | undefined;
  /** Free-form unit string (`ms`, `s`, `%`, `bytes`, `MB`, `/min`, ...). */
  unit?: string;
}

/** Rendered for null / non-finite input so gaps read as "no data", not zero. */
export const NO_VALUE = "-";

/** Drop trailing zeros of a fixed-decimals string ("1.50" -> "1.5", "2.0" -> "2"). */
function trimZeros(text: string): string {
  if (!text.includes(".")) return text;
  // `text.replace(/\.?0+$/, "")` without the unanchored regex (quadratic on
  // long zero runs): drop the trailing zeros, then a dot they leave behind.
  const stripped = trimCharsEnd({ value: text, chars: "0" });
  if (stripped === text) return text;
  return stripped.endsWith(".") ? stripped.slice(0, -1) : stripped;
}

/**
 * Decimals proportionate to magnitude: sub-unit values keep two decimals so
 * 0.04 does not collapse to 0, mid values one, hundreds none.
 */
function plainNumber(value: number): string {
  const abs = Math.abs(value);
  if (abs === 0) return "0";
  if (Number.isInteger(value)) return String(value);
  if (abs < 1) return trimZeros(value.toFixed(2));
  if (abs < 100) return trimZeros(value.toFixed(1));
  return String(Math.round(value));
}

/**
 * Percentages near 100 need a second decimal (99.95% is not 100%), and a value
 * strictly below 100 must never round up to a misleading "100".
 */
function formatPercentValue(value: number): string {
  if (value >= 99 && value < 100) {
    const text = trimZeros(value.toFixed(2));
    return text === "100" ? "99.99" : text;
  }
  return plainNumber(value);
}

/** K / M / B / T compaction for large counts (>= 10 000). */
function compactNumber(value: number): string {
  const abs = Math.abs(value);
  if (abs < 10_000) return plainNumber(value);
  const steps = ["", "K", "M", "B", "T"];
  let v = value;
  let i = 0;
  while (Math.abs(v) >= 1000 && i < steps.length - 1) {
    v /= 1000;
    i += 1;
  }
  return `${trimZeros(v.toFixed(Math.abs(v) < 100 ? 1 : 0))}${steps[i]}`;
}

function formatMilliseconds(ms: number): string {
  const abs = Math.abs(ms);
  if (abs === 0) return "0 ms";
  if (abs < 1) return `${trimZeros((ms * 1000).toFixed(0))} µs`;
  if (abs < 1000) return `${plainNumber(ms)} ms`;
  if (abs < 60_000) return `${trimZeros((ms / 1000).toFixed(abs < 10_000 ? 2 : 1))} s`;
  if (abs < 3_600_000) return `${trimZeros((ms / 60_000).toFixed(1))} min`;
  if (abs < 86_400_000) return `${trimZeros((ms / 3_600_000).toFixed(1))} h`;
  const days = trimZeros((ms / 86_400_000).toFixed(1));
  return `${days} ${days === "1" ? "day" : "days"}`;
}

function formatByteCount(bytes: number): string {
  const sign = bytes < 0 ? "-" : "";
  let v = Math.abs(bytes);
  const steps = ["B", "KB", "MB", "GB", "TB", "PB"];
  let i = 0;
  while (v >= 1024 && i < steps.length - 1) {
    v /= 1024;
    i += 1;
  }
  const text = i === 0 ? String(Math.round(v)) : trimZeros(v.toFixed(v < 10 ? 2 : 1));
  return `${sign}${text} ${steps[i]}`;
}

/** Signs (%, /min, x) follow the number directly; every unit made of letters gets a space. */
function glueUnit({ text, unit }: { text: string; unit: string }): string {
  if (unit === "") return text;
  return unit === "x" || !/^\p{L}/u.test(unit)
    ? `${text}${unit}`
    : `${text} ${unit}`;
}

/**
 * Format `value` (expressed in `unit`) for a chart axis, tooltip or tile.
 *
 * - `ms` / `s` scale to µs, ms, s, min, h, days.
 * - `bytes` / `B` scale in 1024 steps (B, KB, MB, GB, ...).
 * - `%` keeps magnitude-proportionate decimals.
 * - Anything else appends the unit (spaced when it is made of letters, like "MB")
 *   and compacts values from 10 000 up ("12.5K/min").
 * - null / NaN / Infinity render as a hyphen.
 */
export function formatMetricUnitValue({
  value,
  unit = "",
}: FormatMetricUnitValueOptions): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return NO_VALUE;
  }
  // UCUM dimensionless ("1") and annotation units ("{request}") carry no
  // display text; the value stands alone.
  const normalizedUnit = unit === "1" || /^\{.*\}$/.test(unit) ? "" : unit;
  switch (normalizedUnit) {
    case "ms": {
      return formatMilliseconds(value);
    }
    case "s":
    case "seconds": {
      return formatMilliseconds(value * 1000);
    }
    case "bytes":
    case "B":
    case "By": {
      return formatByteCount(value);
    }
    case "%":
    case "percent": {
      return `${formatPercentValue(value)}%`;
    }
    default: {
      return glueUnit({ text: compactNumber(value), unit: normalizedUnit });
    }
  }
}
