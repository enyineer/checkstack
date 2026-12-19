import { formatDateTime } from "@checkstack/ui";
import { evaluateBoolean, parseCondition } from "@checkstack/template-engine";
import { extractErrorMessage } from "@checkstack/common";
import type { ExampleScopeResult } from "@checkstack/automation-common";
import { parseRunNowPayload } from "../pages/run-now.logic";

/**
 * Pure helpers behind "test this filter against a sample event": build a
 * believable example payload from a trigger's JSON Schema, show the sample
 * value of each field next to its name in the field picker, and evaluate a bare
 * filter expression against an example without running anything.
 */

export { sampleEventPayload } from "@checkstack/automation-common";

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

/**
 * The example event the filter test starts with: the payload of the run
 * picked as the editor's example data when that run was fired by THIS
 * trigger, else the trigger's schema example.
 */
export function filterSampleFor({
  event,
  scope,
  schemaPayload,
}: {
  event: string;
  scope: ExampleScopeResult | undefined;
  schemaPayload: Record<string, unknown>;
}): { payload: Record<string, unknown>; label: string; key: string } {
  if (
    scope &&
    (scope.source === "run" || scope.source === "last-run") &&
    scope.trigger.event === event
  ) {
    const when = scope.runAt
      ? ` at ${formatDateTime(scope.runAt)}`
      : "";
    return {
      payload: scope.trigger.payload,
      label: `From the run${when} (secrets hidden)`,
      key: `run:${scope.runId ?? ""}`,
    };
  }
  return {
    payload: schemaPayload,
    label: "Built from the trigger's schema (not real data)",
    key: "schema",
  };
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
