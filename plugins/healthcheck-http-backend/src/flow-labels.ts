/**
 * Readable names of a flow's flattened result fields (`steps.<id>.<metric>`)
 * and of the compiled paths into its responses, for failure messages.
 */
import type { FieldDescription } from "@checkstack/common";
import { FLOW_RESPONSES_FIELD } from "@checkstack/healthcheck-http-common";

export const STEP_FIELD_LABELS: Record<string, string> = {
  statusCode: "status code",
  responseTimeMs: "response time",
  ok: "answered 2xx or 3xx",
  bodyLength: "body size",
  bodyTruncated: "body too large to check completely",
  skipped: "skipped",
};

type PrefixOf = (stepId: string) => string;

function describeStepField({
  field,
  prefixOf,
}: {
  field: string;
  prefixOf: PrefixOf;
}): FieldDescription | undefined {
  const match = /^steps\.([a-z0-9_]+)\.(\w+)$/.exec(field);
  if (!match) return undefined;
  const [, stepId = "", metric = ""] = match;
  const label = STEP_FIELD_LABELS[metric];
  if (!label) return undefined;
  return {
    label: `${prefixOf(stepId)}${label}`,
    ...(metric === "responseTimeMs" ? { unit: "ms" } : {}),
  };
}

/** `$["me"]["json"].name` reads `Step "me" body $.name`, never the compiled path. */
export function describeResponsePath({
  jsonPath,
  prefixOf,
}: {
  jsonPath: string;
  prefixOf: PrefixOf;
}): string {
  const match = /^\$\["([a-z0-9_]+)"\]\["(json|body|headers)"\](.*)$/.exec(jsonPath);
  if (!match) return jsonPath;
  const [, stepId = "", kind, rest = ""] = match;
  const prefix = prefixOf(stepId);
  if (kind === "headers") {
    const header = /^\["([^"]+)"\]$/.exec(rest);
    return header ? `${prefix}header ${header[1]}` : `${prefix}headers`;
  }
  if (rest === "") return `${prefix}body`;
  return `${prefix}body $${rest.startsWith("[") || rest.startsWith(".") ? rest : `.${rest}`}`;
}

/**
 * The name of a flattened flow field. `withStep: false` leaves the step out,
 * for a sentence that already names it ("Stopped at Who am I: status code ...").
 */
export function describeFlowField({
  field,
  withStep = true,
}: {
  field: string;
  withStep?: boolean;
}): FieldDescription | undefined {
  const prefixOf: PrefixOf = (stepId) => (withStep ? `Step "${stepId}" ` : "");
  if (field === FLOW_RESPONSES_FIELD) {
    return {
      label: "Step response",
      describePath: (jsonPath) => describeResponsePath({ jsonPath, prefixOf }),
    };
  }
  return describeStepField({ field, prefixOf });
}
