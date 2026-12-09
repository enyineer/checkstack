import { evaluateBoolean, parseCondition } from "@checkstack/template-engine";
import { extractErrorMessage } from "@checkstack/common";
import { parseRunNowPayload } from "../pages/run-now.logic";

/**
 * Pure helpers behind "test this filter against a sample event": build a
 * believable example payload from a trigger's JSON Schema, show the sample
 * value of each field next to its name in the field picker, and evaluate a bare
 * filter expression against an example without running anything.
 */

interface SchemaNode {
  type?: string | string[];
  properties?: Record<string, SchemaNode>;
  items?: SchemaNode;
  enum?: unknown[];
  default?: unknown;
  examples?: unknown[];
  format?: string;
  anyOf?: SchemaNode[];
  oneOf?: SchemaNode[];
}

const MAX_DEPTH = 3;

function sampleNode(node: SchemaNode | undefined, depth: number): unknown {
  if (!node) return null;
  if (node.default !== undefined) return node.default;
  if (node.examples && node.examples.length > 0) return node.examples[0];
  if (node.enum && node.enum.length > 0) return node.enum[0];
  const variant = node.anyOf?.find((v) => v.type !== "null") ?? node.oneOf?.[0];
  if (variant) return sampleNode(variant, depth);
  const type = Array.isArray(node.type)
    ? node.type.find((t) => t !== "null")
    : node.type;
  switch (type) {
    case "object": {
      if (depth >= MAX_DEPTH) return {};
      const out: Record<string, unknown> = {};
      for (const [key, child] of Object.entries(node.properties ?? {})) {
        out[key] = sampleNode(child, depth + 1);
      }
      return out;
    }
    case "array": {
      return depth >= MAX_DEPTH ? [] : [sampleNode(node.items, depth + 1)];
    }
    case "string": {
      return node.format === "date-time" ? "2026-01-01T12:00:00.000Z" : "example";
    }
    case "number":
    case "integer": {
      return 1;
    }
    case "boolean": {
      return true;
    }
    default: {
      return null;
    }
  }
}

/**
 * An example payload with EVERY field filled (enum -> first member, string ->
 * "example", number -> 1, boolean -> true), so a filter has something to match.
 * Unlike the Run now skeleton this is not limited to required fields.
 */
export function sampleEventPayload(schema: unknown): Record<string, unknown> {
  const value = sampleNode(schema as SchemaNode | undefined, 0);
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Short display text for a sample leaf value. */
export function formatSampleValue(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "object") return Array.isArray(value) ? "[...]" : "{...}";
  return String(value);
}

/**
 * Flatten a sample payload to `trigger.payload.<path>` -> display text, so the
 * field picker can show an example next to each field name. Arrays are not
 * descended into (paths into arrays are not offered by the picker either).
 */
export function flattenSampleValues(
  payload: Record<string, unknown>,
): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (value: unknown, path: string) => {
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      for (const [key, child] of Object.entries(value)) {
        walk(child, `${path}.${key}`);
      }
      return;
    }
    out.set(path, formatSampleValue(value));
  };
  walk(payload, "trigger.payload");
  return out;
}

export type FilterPreviewResult =
  | { kind: "empty" }
  | { kind: "match" }
  | { kind: "no-match" }
  | { kind: "bad-payload"; message: string }
  | { kind: "error"; message: string };

/**
 * Evaluate a bare filter expression against an example event, with the same
 * engine and context shape the trigger uses (`trigger.event`,
 * `trigger.payload`). Never throws; a parse or evaluation error comes back as
 * `error` with the engine's message so the author can fix the expression.
 */
export function evaluateFilterAgainstSample({
  expression,
  event,
  payloadText,
}: {
  expression: string | undefined;
  event: string;
  payloadText: string;
}): FilterPreviewResult {
  if (!expression || expression.trim() === "") return { kind: "empty" };
  const parsedPayload = parseRunNowPayload(payloadText);
  if (!parsedPayload.ok) {
    return { kind: "bad-payload", message: parsedPayload.error };
  }
  try {
    const matched = evaluateBoolean(parseCondition(expression), {
      trigger: { event, payload: parsedPayload.payload },
    });
    return { kind: matched ? "match" : "no-match" };
  } catch (error) {
    return {
      kind: "error",
      message: extractErrorMessage(error),
    };
  }
}

/** Human sentence for a preview result. */
export function describePreviewResult(result: FilterPreviewResult): string {
  switch (result.kind) {
    case "empty": {
      return "No filter set: every event starts a run.";
    }
    case "match": {
      return "This example event matches, so the trigger would fire.";
    }
    case "no-match": {
      return "This example event does not match, so the trigger would not fire.";
    }
    case "bad-payload": {
      return result.message;
    }
    case "error": {
      return `The filter could not be evaluated: ${result.message}`;
    }
  }
}
