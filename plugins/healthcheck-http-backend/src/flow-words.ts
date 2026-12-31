/**
 * A STORED flow result in words, with the steps under the names they have in
 * the check today. Reads what every release stored: older ones wrote step ids
 * and result keys into their messages.
 */
import type { CollectorResultWords } from "@checkstack/healthcheck-backend-api";
import { transportCause, type ResultFieldWords } from "@checkstack/healthcheck-common";
import {
  FLOW_RESPONSES_FIELD,
  FLOW_SUCCESS_FIELD,
  stepResultKey,
} from "@checkstack/healthcheck-http-common";
import { describeResponsePath, STEP_FIELD_LABELS } from "./flow-labels";

/** `Step "Check out": the rest`, as the flow runner stores a step's failure. */
const STEP_PREFIX = /^Step "([^"]+)":\s*/;
/** The same step inside a sentence: `Step "check_out" status code should ...`. */
const STEP_IN_TEXT = /\bStep "[^"]+"\s+/g;
const STEP_KEY = /\bsteps\.([a-z0-9_]+)\.(\w+)\b/g;
const RESPONSE_PATH = /\$\["[a-z0-9_]+"\]\["(?:json|body|headers)"\](?:\["[^"]+"\]|\[[\w*]+\]|\.\w+)*/g;
const RESPONSE_PARTS = /^\$\["([a-z0-9_]+)"\]\["(json|body|headers)"\](.*)$/;

/** "check_out" as a name, for a step the check no longer has: "Check out". */
function nameFromId(stepId: string): string {
  const words = stepId.replaceAll("_", " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : stepId;
}

export function describeFlowResult({
  steps,
  result,
  fields,
  error,
}: {
  steps: ReadonlyArray<{ id: string; name: string }>;
  result: Record<string, unknown>;
  fields: ReadonlyArray<{ field: string; jsonPath?: string }>;
  error?: string;
}): CollectorResultWords {
  const names = new Map(steps.map((step) => [step.id, step.name]));
  const known = new Set(names.values());
  const nameOf = (stepId: string): string => names.get(stepId) ?? nameFromId(stepId);

  /** A stored message as the step it is about and what it says, without keys. */
  const inWords = (message: string): { part?: string; text: string } => {
    const quoted = STEP_PREFIX.exec(message)?.[1];
    const text = message
      .replace(STEP_PREFIX, "")
      .replaceAll(STEP_IN_TEXT, "")
      .replaceAll(
        STEP_KEY,
        (key, _stepId: string, metric: string) => STEP_FIELD_LABELS[metric] ?? key,
      )
      .replaceAll(RESPONSE_PATH, (jsonPath) =>
        describeResponsePath({ jsonPath, prefixOf: () => "" }),
      );
    if (quoted === undefined) return { text };
    return { part: known.has(quoted) ? quoted : nameOf(quoted), text };
  };

  const why =
    typeof result.failureReason === "string" ? inWords(result.failureReason) : undefined;

  const wordsOf = ({
    field,
    jsonPath,
  }: {
    field: string;
    jsonPath?: string;
  }): ResultFieldWords | undefined => {
    const asked = { field, ...(jsonPath ? { jsonPath } : {}) };
    if (field === FLOW_SUCCESS_FIELD) {
      return { ...asked, label: "Flow completed", sumsUp: true, ...(why ? { failure: why } : {}) };
    }
    if (field === "failureReason" && why) {
      const text = transportCause({ message: why.text }) ?? why.text;
      return {
        ...asked,
        label: "Failure reason",
        value: why.part ? `${why.part}: ${text}` : text,
      };
    }
    if (field === "failedStep" && typeof result.failedStep === "string") {
      return { ...asked, label: "Failed step", value: nameOf(result.failedStep) };
    }
    if (field === FLOW_RESPONSES_FIELD && jsonPath) {
      const match = RESPONSE_PARTS.exec(jsonPath);
      if (!match) return undefined;
      const [, stepId = "", kind, rest = ""] = match;
      return {
        ...asked,
        part: nameOf(stepId),
        label: kind === "headers" ? "Response headers" : "Response body",
        ...(rest ? { path: `$${rest}` } : {}),
      };
    }
    const [, stepId, metric = ""] = /^steps\.([a-z0-9_]+)\.(\w+)$/.exec(field) ?? [];
    const label = STEP_FIELD_LABELS[metric];
    if (!stepId || !label) return undefined;
    const statusCode = result[stepResultKey({ stepId, field: "statusCode" })];
    return {
      ...asked,
      part: nameOf(stepId),
      label: label.charAt(0).toUpperCase() + label.slice(1),
      ...(metric === "responseTimeMs" ? { unit: "ms" } : {}),
      ...(metric === "ok"
        ? {
            failure: {
              text:
                typeof statusCode === "number"
                  ? `status code ${statusCode}, expected 2xx or 3xx`
                  : "the request got no answer",
            },
          }
        : {}),
    };
  };

  return {
    fields: fields.flatMap((asked) => wordsOf(asked) ?? []),
    ...(error ? { error: inWords(error) } : {}),
  };
}
