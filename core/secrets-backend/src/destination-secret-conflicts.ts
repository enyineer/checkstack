import { z } from "zod";
import { isDestinationSchema, isSecretSchema } from "@checkstack/backend-api";
import { isSecretClearSentinel, schemaAlternatives } from "@checkstack/common";

/**
 * Shared, domain-agnostic half of the "kept secret + changed destination"
 * write guard (health-check configs, automation action configs).
 *
 * The editors round-trip a redacted config, so a kept secret (blank / absent,
 * the stored reference sent back, or an opaque stored-secret marker) is sent
 * again by the platform without the caller ever seeing it. If the same update
 * changes WHERE the config connects (an `x-destination` field: host, URL, base
 * URL, port, proxy URL), the stored credential would follow it there. This walk
 * pairs ONE scope's incoming value with its stored value and reports both sides;
 * the owning plugin decides who may do it.
 */
export interface DestinationSecretConflicts {
  /** Paths of destination fields whose raw value changed. */
  changedDestinations: string[];
  /** Paths of secret fields whose stored value is kept by this update. */
  keptSecrets: string[];
}

/** The schema's `.default()` value, if any wrapper declares one. */
function defaultValueOf(schema: z.ZodTypeAny): unknown {
  let current = schema;
  for (;;) {
    if (current instanceof z.ZodDefault) {
      return current.def.defaultValue;
    }
    if (current instanceof z.ZodOptional || current instanceof z.ZodNullable) {
      current = current.unwrap() as z.ZodTypeAny;
      continue;
    }
    return undefined;
  }
}

/**
 * Normalize a destination value for comparison: blank/absent falls back to
 * the schema default (so an explicit default equals an omitted field), and an
 * empty string equals absent. Template strings compare RAW - a template only
 * counts as changed when its text changes.
 */
function normalizeDestination(schema: z.ZodTypeAny, value: unknown): unknown {
  const isBlank =
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "");
  if (!isBlank) return value;
  const fallback = defaultValueOf(schema);
  if (
    fallback === undefined ||
    (typeof fallback === "string" && fallback.trim() === "")
  ) {
    return undefined;
  }
  return fallback;
}

const isAnnotated = (schema: z.ZodTypeAny): boolean =>
  isSecretSchema(schema) || isDestinationSchema(schema);

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object") return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * PURE: walk ONE scope pairing `incoming` with `stored` under `schema`, and
 * append changed destination paths and kept secret paths (prefixed with
 * `prefix`) to `result`.
 *
 * A secret is KEPT when the stored value is set and the incoming one is blank /
 * absent or identical, or - whatever is stored - when the incoming value is a
 * stored-secret handle (`isStoredHandle`, e.g. an automation `__autosecret__:`
 * marker copied into a new step). A newly typed value or the clear sentinel is
 * not kept.
 */
export function scanDestinationSecretScope({
  schema,
  incoming,
  stored,
  prefix,
  result,
  isStoredHandle,
}: {
  schema: z.ZodTypeAny;
  incoming: unknown;
  stored: unknown;
  prefix: string;
  result: DestinationSecretConflicts;
  isStoredHandle?: (value: string) => boolean;
}): void {
  const walk = (
    nodeSchema: z.ZodTypeAny,
    incomingValue: unknown,
    storedValue: unknown,
    path: string,
  ): void => {
    if (isSecretSchema(nodeSchema)) {
      if (isSecretClearSentinel(incomingValue)) return;
      const incomingIsSet =
        typeof incomingValue === "string" && incomingValue.trim() !== "";
      if (incomingIsSet && isStoredHandle?.(incomingValue)) {
        result.keptSecrets.push(path);
        return;
      }
      const storedIsSet =
        typeof storedValue === "string" && storedValue.trim() !== "";
      if (!storedIsSet) return;
      // Blank/absent = "keep existing" (mergeConfigSecrets); a value identical
      // to the stored one (e.g. a `${{ secrets.* }}` reference round-tripped
      // by the redacted read) is kept too. A newly typed value is not.
      if (!incomingIsSet || incomingValue === storedValue) {
        result.keptSecrets.push(path);
      }
      return;
    }

    if (isDestinationSchema(nodeSchema)) {
      const before = normalizeDestination(nodeSchema, storedValue);
      const after = normalizeDestination(nodeSchema, incomingValue);
      if (!sameValue(before, after)) result.changedDestinations.push(path);
      return;
    }

    // Conservative: scan every union branch and both sides of a pipe (fields
    // are keyed by name, so a field shared across branches is found once per
    // branch; callers dedupe).
    for (const alternative of schemaAlternatives(nodeSchema)) {
      if (alternative !== nodeSchema && isAnnotated(alternative)) {
        walk(alternative, incomingValue, storedValue, path);
        continue;
      }
      if (alternative instanceof z.ZodObject) {
        const incomingRecord = asRecord(incomingValue);
        const storedRecord = asRecord(storedValue);
        if (!incomingRecord && !storedRecord) continue;
        const shape = alternative.shape as Record<string, z.ZodTypeAny>;
        for (const [key, fieldSchema] of Object.entries(shape)) {
          walk(
            fieldSchema,
            incomingRecord?.[key],
            storedRecord?.[key],
            `${path}.${key}`,
          );
        }
        continue;
      }
      if (
        alternative instanceof z.ZodRecord ||
        alternative instanceof z.ZodMap
      ) {
        const incomingRecord = asRecord(incomingValue) ?? {};
        const storedRecord = asRecord(storedValue) ?? {};
        for (const key of new Set([
          ...Object.keys(incomingRecord),
          ...Object.keys(storedRecord),
        ])) {
          walk(
            alternative.def.valueType as z.ZodTypeAny,
            incomingRecord[key],
            storedRecord[key],
            `${path}.${key}`,
          );
        }
        continue;
      }
      if (alternative instanceof z.ZodArray) {
        const incomingArray = Array.isArray(incomingValue) ? incomingValue : [];
        const storedArray = Array.isArray(storedValue) ? storedValue : [];
        const element = alternative.element as z.ZodTypeAny;
        const length = Math.max(incomingArray.length, storedArray.length);
        for (let index = 0; index < length; index++) {
          walk(
            element,
            incomingArray[index],
            storedArray[index],
            `${path}[${index}]`,
          );
        }
      }
    }
  };

  walk(schema, incoming, stored, prefix);
}

/** Dedupe both path lists (union branches can report a field twice). */
export function dedupeDestinationSecretConflicts(
  conflicts: DestinationSecretConflicts,
): DestinationSecretConflicts {
  return {
    changedDestinations: [...new Set(conflicts.changedDestinations)],
    keptSecrets: [...new Set(conflicts.keptSecrets)],
  };
}
