/**
 * Per-stream trace-id / span-id extraction for sources that do not emit W3C ids
 * natively (plain-text native lines, syslog, arbitrary JSON shapes). Applied at
 * flush time (the one seam every ingest path converges on) ONLY when the line
 * does not already carry the id - OTLP ids and the native reserved keys always
 * win. A pure module: no IO, browser-safe (only type imports + `RegExp`).
 *
 * Each field's rule is tried as: attribute paths in order (dot-notation into the
 * line's attributes; the first STRING hit wins), then a body regex whose first
 * capture group is the id. Extracted ids are trimmed, dash-stripped and
 * lowercased; an empty or over-long id is discarded.
 */

import {
  compileUserPattern,
  type LinearRegex,
  type PatternBudget,
  PatternLimitError,
} from "@checkstack/common";
import {
  MAX_EXTRACTED_TRACE_ID_LENGTH,
  TRACE_EXTRACTION_BODY_SLICE,
  TRACE_EXTRACTION_FLUSH_STEPS,
  type TraceExtractionFieldRule,
  type TraceExtractionRules,
} from "../schemas";

/** A field rule with its body regex compiled once (or null if it can't compile). */
interface CompiledFieldRule {
  attributePaths: string[];
  bodyRegex: LinearRegex | null;
}

/**
 * A stream's extraction rules with every `bodyRegex` compiled ONCE (per config
 * application), so the flush loop never re-compiles per line. `null` when the
 * stream declares no usable rule.
 */
export interface CompiledTraceExtraction {
  traceId: CompiledFieldRule | null;
  spanId: CompiledFieldRule | null;
  /** What the body regexes may still cost in this flush. */
  budget: PatternBudget;
  /** Lines whose body regex did not run to its end because of the budget. */
  linesOverBudget: number;
}

/**
 * Compile a stream's {@link TraceExtractionRules} once. Returns `null` when
 * neither field has a usable rule (no attribute paths and no compilable regex),
 * so a caller can cheaply skip extraction entirely. A stored `bodyRegex` that
 * cannot be used is treated as absent.
 */
export function compileTraceExtraction(
  rules: TraceExtractionRules | undefined,
): CompiledTraceExtraction | null {
  if (!rules) return null;
  const traceId = compileFieldRule(rules.traceId);
  const spanId = compileFieldRule(rules.spanId);
  if (!traceId && !spanId) return null;
  return {
    traceId,
    spanId,
    budget: { steps: TRACE_EXTRACTION_FLUSH_STEPS },
    linesOverBudget: 0,
  };
}

function compileFieldRule(
  rule: TraceExtractionFieldRule | undefined,
): CompiledFieldRule | null {
  if (!rule) return null;
  const attributePaths = rule.attributePaths ?? [];
  const bodyRegex = rule.bodyRegex
    ? (compileUserPattern({ pattern: rule.bodyRegex }).regex ?? null)
    : null;
  if (attributePaths.length === 0 && !bodyRegex) return null;
  return { attributePaths, bodyRegex };
}

/**
 * Resolve a line's trace/span ids, NORMALIZING a natively-carried id and, only
 * when the line lacks a usable one, filling it from the compiled rules.
 *
 * A carried id (from OTLP or the native reserved keys) is normalized the SAME
 * way an extracted id is - so a native `"4BF92F35-7B34-..."` matches the
 * lowercase, dash-stripped W3C id tracestream stores, and both persistence and
 * the exact-match queries agree. A carried id that normalizes to nothing (empty
 * string, all-whitespace/dashes, or over-long) is treated as ABSENT: extraction
 * may then fill it, and it never lands in storage as a `''` that would sit
 * unqueryable in the partial index. Runs for every stored line (even with no
 * rules) precisely so carried ids are always normalized at this one seam.
 */
export function applyTraceExtraction({
  compiled,
  attributes,
  body,
  traceId,
  spanId,
}: {
  compiled: CompiledTraceExtraction | null;
  attributes: Record<string, unknown> | undefined;
  body: string;
  traceId: string | undefined;
  spanId: string | undefined;
}): { traceId: string | undefined; spanId: string | undefined } {
  return {
    traceId: resolveId({
      carried: traceId,
      rule: compiled?.traceId ?? null,
      compiled,
      attributes,
      body,
    }),
    spanId: resolveId({
      carried: spanId,
      rule: compiled?.spanId ?? null,
      compiled,
      attributes,
      body,
    }),
  };
}

function resolveId({
  carried,
  rule,
  compiled,
  attributes,
  body,
}: {
  carried: string | undefined;
  rule: CompiledFieldRule | null;
  compiled: CompiledTraceExtraction | null;
  attributes: Record<string, unknown> | undefined;
  body: string;
}): string | undefined {
  const normalizedCarried =
    carried === undefined ? undefined : normalizeTraceId(carried);
  // A carried id that survives normalization wins (OTLP / reserved-key ids); a
  // carried id that normalizes to nothing is treated as absent so a rule may
  // still fill it.
  if (normalizedCarried !== undefined) return normalizedCarried;
  return extractField({ rule, compiled, attributes, body });
}

function extractField({
  rule,
  compiled,
  attributes,
  body,
}: {
  rule: CompiledFieldRule | null;
  compiled: CompiledTraceExtraction | null;
  attributes: Record<string, unknown> | undefined;
  body: string;
}): string | undefined {
  if (!rule || !compiled) return undefined;

  // Attribute paths first: the first path whose value is a string wins.
  for (const path of rule.attributePaths) {
    const value = getByPath({ attributes, path });
    if (typeof value === "string") {
      return normalizeTraceId(value);
    }
  }

  // Then the body regex, run against at most the leading slice and within what
  // is left of the flush's budget.
  if (rule.bodyRegex) {
    if (compiled.budget.steps <= 0) {
      compiled.linesOverBudget += 1;
      return undefined;
    }
    try {
      const match = rule.bodyRegex.exec({
        text: body.slice(0, TRACE_EXTRACTION_BODY_SLICE),
        budget: compiled.budget,
      });
      const captured = match?.[1];
      if (typeof captured === "string") return normalizeTraceId(captured);
    } catch (error) {
      if (!(error instanceof PatternLimitError)) throw error;
      compiled.linesOverBudget += 1;
    }
  }

  return undefined;
}

/**
 * Normalize a trace/span id to its canonical stored form: trim, strip dashes,
 * lowercase. Returns `undefined` (the id is discarded / treated as absent) when
 * it is empty or longer than {@link MAX_EXTRACTED_TRACE_ID_LENGTH} chars after
 * normalization. Applied to BOTH extracted ids and natively-carried ids so
 * storage and the exact-match queries share one canonical form; a query input
 * is normalized through the same function before it is compared.
 */
export function normalizeTraceId(raw: string): string | undefined {
  const normalized = raw.trim().replaceAll("-", "").toLowerCase();
  if (normalized.length === 0) return undefined;
  if (normalized.length > MAX_EXTRACTED_TRACE_ID_LENGTH) return undefined;
  return normalized;
}

/**
 * Resolve a dot-notation path into a line's attributes. A literal flat key is
 * tried first (syslog emits dotted flat keys like `host.name`), then nested
 * object traversal (native JSON keeps nested shapes, e.g. `ctx.trace_id` reaches
 * `attributes.ctx.trace_id`). Returns `undefined` for a missing path.
 */
function getByPath({
  attributes,
  path,
}: {
  attributes: Record<string, unknown> | undefined;
  path: string;
}): unknown {
  if (!attributes) return undefined;
  if (Object.prototype.hasOwnProperty.call(attributes, path)) {
    return attributes[path];
  }
  const parts = path.split(".");
  let current: unknown = attributes;
  for (const part of parts) {
    if (
      typeof current !== "object" ||
      current === null ||
      Array.isArray(current)
    ) {
      return undefined;
    }
    // The cast is the standard narrowing for a checked plain object: TS cannot
    // narrow `object` to an index-signature type without one (the guard above
    // excludes null/arrays/non-objects).
    const record = current as Record<string, unknown>;
    if (!Object.prototype.hasOwnProperty.call(record, part)) return undefined;
    current = record[part];
  }
  return current;
}
