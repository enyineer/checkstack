import { countLabel, formatDuration } from "@checkstack/common";

/**
 * Field path humanization for anomaly rows (pure, shared by the system widget
 * and the Anomalies page).
 */

/** Separates the check item's own id from its type in a field path. */
const INSTANCE_SEPARATOR = "#";

/**
 * The stored path of one collector result field.
 *
 * A check with ONE item of a type uses the type alone, so its history,
 * overrides and mutes survive when the item is replaced:
 *   `collectors.healthcheck-http.request.responseTimeMs`
 * A check with several items of the type names the item too (`instanceId`),
 * because each measures something else and needs its own normal:
 *   `collectors.healthcheck-http.request#<item id>.responseTimeMs`
 */
export function collectorFieldPath({
  collectorId,
  instanceId,
  fieldName,
}: {
  collectorId: string;
  instanceId?: string;
  fieldName: string;
}): string {
  const item =
    instanceId === undefined ? collectorId : `${collectorId}${INSTANCE_SEPARATOR}${instanceId}`;
  return `collectors.${item}.${fieldName}`;
}

/** The path without the field: which check item (or item type) it belongs to. */
export function collectorPathOwner({ fieldPath }: { fieldPath: string }): string {
  return fieldPath.slice(0, Math.max(0, fieldPath.lastIndexOf(".")));
}

/**
 * The path that stands for the field on every item of the type. Settings and
 * mutes are made per type, so they are looked up under this path as well.
 */
export function sharedFieldPath({ fieldPath }: { fieldPath: string }): string {
  const start = fieldPath.indexOf(INSTANCE_SEPARATOR);
  return start === -1
    ? fieldPath
    : fieldPath.slice(0, start) + fieldPath.slice(fieldPath.lastIndexOf("."));
}

/**
 * Parses a raw anomaly field path like
 *   `collectors.healthcheck-http.request.responseTimeMs`
 * into structured display info:
 *   { label: "Response time", source: "HTTP request", strategy: "healthcheck-http" }
 */
export function parseFieldPath(fieldPath: string): {
  label: string;
  source: string;
  strategy: string;
} {
  // Field paths follow the pattern: collectors.<strategyId>.<collectorId>.<fieldName>
  const parts = sharedFieldPath({ fieldPath }).split(".");

  if (parts[0] !== "collectors" || parts.length < 3) {
    // Platform-measured top-level paths (`latencyMs`) and unknown shapes:
    // never show the raw key, humanize its last segment instead.
    const last = parts.at(-1) ?? fieldPath;
    const known = PLATFORM_FIELD_LABELS[last];
    return {
      label: known ?? humanizeFieldName(last),
      source: "",
      strategy: "",
    };
  }

  const strategyId = parts[1]; // e.g. "healthcheck-http"
  const fieldName = parts.at(-1) ?? fieldPath; // e.g. "responseTimeMs"

  // Extract collector id (everything between strategy and field)
  const collectorParts = parts.slice(2, -1); // e.g. ["request"]
  const collectorId = collectorParts.join(" "); // e.g. "request"

  return {
    label: humanizeFieldName(fieldName),
    source: humanizeCollectorSource(strategyId, collectorId),
    strategy: strategyId,
  };
}

/** Labels for the fields the platform itself measures (not collector fields). */
const PLATFORM_FIELD_LABELS: Record<string, string> = {
  latencyMs: "Response time",
};

/** Convert camelCase/snake_case field names to human-readable labels */
function humanizeFieldName(name: string): string {
  // Strip common suffixes for cleaner display
  const cleaned = name
    .replace(/Ms$/, "")
    .replace(/Seconds$/, "")
    .replace(/Bytes$/, "")
    .replace(/Count$/, "");

  // camelCase → spaces
  const spaced = cleaned.replaceAll(/([a-z])([A-Z])/g, "$1 $2");

  // snake_case → spaces
  const words = spaced.replaceAll("_", " ");

  // Sentence case: only the first letter is capitalized.
  const lower = words.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function humanizeCollectorSource(strategyId: string, collectorId: string): string {
  const cleanStrategy = strategyId.replace(/^healthcheck-/, "").toUpperCase();

  if (collectorId) {
    const spaced = collectorId.split("-").join(" ");
    const cleanCollector = spaced.charAt(0).toUpperCase() + spaced.slice(1);
    return `${cleanStrategy} · ${cleanCollector}`;
  }

  return cleanStrategy;
}

// ─── Human wording for a detected anomaly (triage rows, problem titles) ─────

/** Which way an observed value left its normal level. */
export type AnomalyDirectionWord = "above" | "below" | "unusual";

/** The unit a field's name implies (`responseTimeMs` is "ms"); empty when unknown. */
export function fieldUnitOf({ fieldPath }: { fieldPath: string }): string {
  const name = fieldPath.split(".").at(-1) ?? fieldPath;
  if (name.endsWith("Ms")) return "ms";
  if (name.endsWith("Seconds")) return "s";
  if (name.endsWith("Bytes")) return "B";
  return "";
}

/** Round to at most 2 decimals (whole numbers from 100 up), no trailing zeros. */
export function roundAnomalyValue({ value }: { value: number }): number {
  return Math.abs(value) >= 100 ? Math.round(value) : Math.round(value * 100) / 100;
}

/** A value as a person reads it: "720 ms", "5.8 s", rounded, with the field's unit when known. */
export function formatAnomalyValue({
  fieldPath,
  value,
}: {
  fieldPath: string;
  value: string | number | boolean;
}): string {
  const numeric = typeof value === "number" ? value : Number(value);
  const isNumber = typeof value !== "boolean" && value !== "" && Number.isFinite(numeric);
  if (!isNumber) return String(value);
  const unit = fieldUnitOf({ fieldPath });
  if (unit === "ms") return formatDuration({ ms: numeric, fractional: true });
  if (unit === "s") return formatDuration({ ms: numeric * 1000, fractional: true });
  const text = String(roundAnomalyValue({ value: numeric }));
  return unit ? `${text} ${unit}` : text;
}

/** Which way `observed` left `baseline`; "unusual" when either is not a number or they are equal. */
export function anomalyDirectionWord({
  observed,
  baseline,
}: {
  observed: string | number | boolean;
  baseline: number | null | undefined;
}): AnomalyDirectionWord {
  if (baseline === null || baseline === undefined || typeof observed === "boolean") {
    return "unusual";
  }
  const value = typeof observed === "number" ? observed : Number(observed);
  if (observed === "" || !Number.isFinite(value) || !Number.isFinite(baseline)) {
    return "unusual";
  }
  if (value > baseline) return "above";
  return value < baseline ? "below" : "unusual";
}

/**
 * An unusual value next to its usual one: "720 ms, usually about 300 ms". The
 * system page, the anomaly lists and the embeds all say it this way. Without a
 * usual value it is the value alone.
 */
export function describeAnomalyReading({
  fieldPath,
  observedValue,
  baselineValue,
}: {
  fieldPath: string;
  observedValue: string | number | boolean;
  baselineValue: number | null | undefined;
}): string {
  const observed = formatAnomalyValue({ fieldPath, value: observedValue });
  if (baselineValue === null || baselineValue === undefined) return observed;
  return `${observed}, usually about ${formatAnomalyValue({ fieldPath, value: baselineValue })}`;
}

/** One field's human phrase: "Response time above normal", "Success rate drifting down". */
export function anomalyFieldPhrase({
  fieldPath,
  kind,
  direction,
}: {
  fieldPath: string;
  kind: "spike" | "drift";
  direction: AnomalyDirectionWord;
}): string {
  const { label } = parseFieldPath(fieldPath);
  if (kind === "drift") {
    const way = direction === "above" ? " up" : direction === "below" ? " down" : "";
    return `${label} drifting${way}`;
  }
  return direction === "unusual" ? `${label} unusual` : `${label} ${direction} normal`;
}

/**
 * The headline of every anomalous field of one check: the single field's
 * phrase, or "3 metrics unusual" when several are at once.
 */
export function anomalyHeadline({
  fields,
}: {
  fields: ReadonlyArray<{
    fieldPath: string;
    kind: "spike" | "drift";
    direction: AnomalyDirectionWord;
  }>;
}): string {
  if (fields.length === 1) return anomalyFieldPhrase(fields[0]);
  return `${countLabel({ count: fields.length, singular: "metric" })} unusual`;
}
