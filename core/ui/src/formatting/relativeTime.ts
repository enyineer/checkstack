/**
 * Relative-time formatting.
 *
 * The single engine for "x ago" strings is `date-fns`' `formatDistanceToNow`,
 * which is already a dependency of `@checkstack/ui`. Picking one engine keeps
 * relative-time wording consistent across the whole UI.
 */

import { formatDistanceToNow } from "date-fns";

import { type DateInput } from "./date";

/** Coerce a {@link DateInput} into a valid `Date`, or `null` if unparseable. */
function toDate(value: DateInput | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

/**
 * Format a date relative to now using `date-fns` (e.g. "5 minutes ago",
 * "in 2 hours"). The trailing/leading "ago"/"in" suffix is included
 * (`addSuffix: true`). Returns an empty string for absent or invalid input.
 */
export function formatRelativeTime(value: DateInput | null | undefined): string {
  const date = toDate(value);
  if (!date) return "";
  return formatDistanceToNow(date, { addSuffix: true });
}

/**
 * Compact, deterministic "x ago" for live-ticking labels: "just now", "8s ago",
 * "3m ago", "2h ago", "4d ago". Unlike {@link formatRelativeTime} it takes an
 * explicit `now` (so a shared ticker drives re-renders and tests need no fake
 * clock) and counts seconds, which `formatDistanceToNow` does not.
 */
export function formatCompactAgo({ from, now }: { from: Date; now: Date }): string {
  const seconds = Math.max(0, Math.round((now.getTime() - from.getTime()) / 1000));
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/**
 * Bare compact span for tight right-aligned meta columns: "now", "41m", "5h",
 * "3d" (no "ago": the column already says what it measures).
 */
export function formatCompactSpan({ from, now }: { from: Date; now: Date }): string {
  const seconds = Math.max(0, Math.round((now.getTime() - from.getTime()) / 1000));
  if (seconds < 60) return "now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}
