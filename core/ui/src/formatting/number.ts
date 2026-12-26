/**
 * Number, byte-size and percentage formatting helpers.
 *
 * Pure, locale-aware (via `Intl`, with an `undefined` locale) and free of any
 * React dependency.
 */

/** Options for {@link formatNumber}. */
export interface FormatNumberOptions {
  /** Minimum number of fraction digits. */
  minimumFractionDigits?: number;
  /** Maximum number of fraction digits. Defaults to `0` (integer display). */
  maximumFractionDigits?: number;
}

/**
 * Format a number with locale-aware thousands separators (e.g. `1234567` ->
 * "1,234,567" in en locales). Defaults to no fraction digits. Returns an empty
 * string for non-finite input (`NaN`, `Infinity`).
 */
export function formatNumber(value: number, opts: FormatNumberOptions = {}): string {
  if (!Number.isFinite(value)) return "";
  const { minimumFractionDigits, maximumFractionDigits = 0 } = opts;
  return new Intl.NumberFormat(undefined, {
    minimumFractionDigits,
    maximumFractionDigits,
  }).format(value);
}

/** Options for {@link formatBytes}. */
export interface FormatBytesOptions {
  /** Maximum fraction digits for the scaled value. Defaults to `1`. */
  fractionDigits?: number;
}

const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB", "PB"] as const;

/**
 * THE size formatter: "512 B", "24 KB", "1.5 MB". One step is 1024, written
 * with the units people know ("KB", never "KiB"). Plain bytes have no fraction
 * digits. Returns an empty string for non-finite input.
 */
export function formatBytes(bytes: number, opts: FormatBytesOptions = {}): string {
  if (!Number.isFinite(bytes)) return "";
  const { fractionDigits = 1 } = opts;
  const sign = bytes < 0 ? "-" : "";
  let value = Math.abs(bytes);
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < BYTE_UNITS.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const formatted = value.toLocaleString(undefined, {
    maximumFractionDigits: unitIndex === 0 ? 0 : fractionDigits,
  });
  return `${sign}${formatted} ${BYTE_UNITS[unitIndex]}`;
}

/** Options for {@link formatPercent}. */
export interface FormatPercentOptions {
  /**
   * Treat the input as an already-scaled percentage (0-100) instead of a
   * ratio (0-1). Defaults to `false`, i.e. the input is a 0-1 ratio.
   */
  alreadyPercent?: boolean;
  /** Number of fraction digits to render. Defaults to `0`. */
  fractionDigits?: number;
}

/**
 * Format a value as a percentage string (e.g. "42%").
 *
 * By default the input is interpreted as a 0-1 ratio (so `0.42` -> "42%").
 * Pass `{ alreadyPercent: true }` when the input is already on a 0-100 scale
 * (so `42` -> "42%"). Returns an empty string for non-finite input.
 */
export function formatPercent(value: number, opts: FormatPercentOptions = {}): string {
  if (!Number.isFinite(value)) return "";
  const { alreadyPercent = false, fractionDigits = 0 } = opts;
  const percent = alreadyPercent ? value : value * 100;
  const formatted = percent.toLocaleString(undefined, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
  return `${formatted}%`;
}

/**
 * Format a SHARE of a whole (a slice of a distribution, "98% of runs") given as
 * a 0-1 fraction. Unlike `formatPercent` it never lies about the edges: a
 * non-zero share is never "0%" (it reads "<0.1%"), a share just below 100% is
 * never "100%" (">99.9%"), small shares keep one decimal ("0.4%", "5.3%") and
 * the rest are whole numbers. Zero reads "0%". Non-finite input gives "".
 */
export function formatShare({ fraction }: { fraction: number }): string {
  if (!Number.isFinite(fraction)) return "";
  const percent = Math.min(1, Math.max(0, fraction)) * 100;
  if (percent === 0) return "0%";
  if (percent < 0.1) return "<0.1%";
  if (percent > 99.9 && percent < 100) return ">99.9%";
  if (percent >= 10) return `${Math.round(percent)}%`;
  const rounded = Math.round(percent * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}%`;
}
