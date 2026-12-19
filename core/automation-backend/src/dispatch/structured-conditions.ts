/**
 * Evaluators for the structured condition variants (Wave 2 Phase 16):
 * `numeric_state`, `time`, and `state`. All pure + synchronous; they read
 * the pre-resolved scope (`health.*`) and compute a FRESH `now` per call
 * (constraint 7 — never the frozen scope `now`).
 */
import {
  evaluate,
  parseCondition,
  type FilterRegistry,
  type TemplateContext,
} from "@checkstack/template-engine";
import {
  durationToMs,
  type NumericStateCondition,
  type StateCondition,
  type TimeCondition,
} from "@checkstack/automation-common";

import { matchesThreshold, toNumberOrNull } from "@checkstack/automation-backend-api";

/**
 * What a `numeric_state` leaf read and decided. The evaluator returns only
 * `passed`; the explainer (`explain/explain-condition.ts`) shows the rest, so
 * both always agree on the verdict.
 */
export interface NumericStateOutcome {
  passed: boolean;
  /** The value `value` resolved to before numeric coercion. */
  raw: unknown;
  /** The coerced number, or `null` when it is not a finite number. */
  value: number | null;
  above?: number;
  below?: number;
}

/**
 * `numeric_state`: resolve `value` (literal number, or a template/path
 * string rendered against scope) and compare to `above` / `below`.
 */
export function inspectNumericStateCondition(
  condition: NumericStateCondition,
  context: TemplateContext,
  filters: FilterRegistry,
): NumericStateOutcome {
  const { value, above, below } = condition.numeric_state;
  let raw: unknown;
  let resolved: number | null;
  if (typeof value === "number") {
    raw = value;
    resolved = Number.isFinite(value) ? value : null;
  } else {
    // Treat the string as a template expression so `{{ }}`-free paths
    // (e.g. `health.system.p95_latency_ms`) resolve to the raw value.
    raw = evaluate(parseCondition(value), context, { filters });
    resolved = toNumberOrNull(raw);
  }
  return {
    passed: matchesThreshold({ value: resolved, above, below }),
    raw,
    value: resolved,
    above,
    below,
  };
}

export function evaluateNumericStateCondition(
  condition: NumericStateCondition,
  context: TemplateContext,
  filters: FilterRegistry,
): boolean {
  return inspectNumericStateCondition(condition, context, filters).passed;
}

/** What a `time` leaf read and decided. */
export interface TimeOutcome {
  passed: boolean;
  /** The IANA timezone the wall clock was read in (defaults to UTC). */
  timezone: string;
  /** Wall-clock minutes since midnight in `timezone`. */
  minutes: number;
  /** Wall-clock weekday in `timezone` (0 = Sunday). */
  weekday: number;
  /** Which part rejected it, when it failed. */
  failedOn?: "weekday" | "window";
  /** `after > before`: a window that wraps midnight. */
  overnight: boolean;
}

/**
 * `time`: gate on time-of-day / weekday in a given timezone. Uses a fresh
 * `now` (passed in) and `Intl` to resolve wall-clock fields in `timezone`.
 */
export function inspectTimeCondition(
  condition: TimeCondition,
  now: Date,
): TimeOutcome {
  const { after, before, weekday, timezone } = condition.time;
  const tz = timezone ?? "UTC";

  const { minutes, weekday: dow } = wallClock(now, tz);
  const afterMin = after ? hhmmToMinutes(after) : undefined;
  const beforeMin = before ? hhmmToMinutes(before) : undefined;
  const overnight =
    afterMin !== undefined && beforeMin !== undefined && afterMin > beforeMin;
  const base = { timezone: tz, minutes, weekday: dow, overnight };

  if (weekday && !weekday.includes(dow)) {
    return { ...base, passed: false, failedOn: "weekday" };
  }

  let inWindow: boolean;
  if (afterMin !== undefined && beforeMin !== undefined) {
    inWindow = overnight
      ? // Overnight window wrapping midnight (e.g. 22:00 → 06:00): match
        // when at/after `after` OR before `before`.
        minutes >= afterMin || minutes < beforeMin
      : // Same-day window: [after, before).
        minutes >= afterMin && minutes < beforeMin;
  } else {
    inWindow = !(
      (afterMin !== undefined && minutes < afterMin) ||
      (beforeMin !== undefined && minutes >= beforeMin)
    );
  }
  return inWindow
    ? { ...base, passed: true }
    : { ...base, passed: false, failedOn: "window" };
}

export function evaluateTimeCondition(
  condition: TimeCondition,
  now: Date,
): boolean {
  return inspectTimeCondition(condition, now).passed;
}

/** What a `state` leaf read and decided. */
export interface StateOutcome {
  passed: boolean;
  /** The entity had a health entry in scope. */
  found: boolean;
  /** The entity's status as read from scope (when found). */
  actualStatus?: unknown;
  /** How long it has held that status, in ms (when found). */
  heldMs?: number;
  /** The required dwell in ms; `null` when `for` could not be resolved. */
  requiredMs?: number | null;
  /** Which part rejected it, when it failed. */
  failedOn?: "missing" | "status" | "duration" | "invalid-duration";
}

/**
 * `state`: read the entity's pre-resolved health from scope and check it
 * is in `status` for at least `for` (from `in_status_for_ms`). No timer —
 * it reads the duration the provider already computed.
 */
export function inspectStateCondition(
  condition: StateCondition,
  context: TemplateContext,
): StateOutcome {
  const { entity, status, for: dwell } = condition.state;
  const health = (context as Record<string, unknown>).health;
  const systems =
    isRecord(health) && isRecord(health.systems) ? health.systems : undefined;
  const entityState =
    systems && isRecord(systems[entity]) ? systems[entity] : undefined;
  if (!entityState) return { passed: false, found: false, failedOn: "missing" };

  const heldMs = toNumberOrNull(entityState.in_status_for_ms) ?? 0;
  const found = { found: true, actualStatus: entityState.status, heldMs };
  const requiredMs = dwell ? durationToMs(dwell) : undefined;

  if (entityState.status !== status) {
    return { ...found, requiredMs, passed: false, failedOn: "status" };
  }
  if (requiredMs === null) {
    return { ...found, requiredMs, passed: false, failedOn: "invalid-duration" };
  }
  if (requiredMs !== undefined && heldMs < requiredMs) {
    return { ...found, requiredMs, passed: false, failedOn: "duration" };
  }
  return { ...found, requiredMs, passed: true };
}

export function evaluateStateCondition(
  condition: StateCondition,
  context: TemplateContext,
): boolean {
  return inspectStateCondition(condition, context).passed;
}

// ─── helpers ─────────────────────────────────────────────────────────────

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":");
  return Number(h) * 60 + Number(m);
}

/**
 * Resolve wall-clock minutes-since-midnight + weekday (0 = Sunday) for a
 * given instant in a given IANA timezone, using Intl (no external tz lib).
 */
function wallClock(
  now: Date,
  timezone: string,
): { minutes: number; weekday: number } {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hour12: false,
  });
  const parts = fmt.formatToParts(now);
  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? "";
  // hour can come back as "24" at midnight in some engines — normalise.
  const hour = Number(get("hour")) % 24;
  const minute = Number(get("minute"));
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const weekday = weekdayMap[get("weekday")] ?? 0;
  return { minutes: hour * 60 + minute, weekday };
}
