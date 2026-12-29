/**
 * The HTTP flow model: an ordered list of request steps, each of which can
 * extract values for later steps and carries its own assertions.
 *
 * This module is pure (zod schemas, types and static validation). The runner
 * lives in `@checkstack/healthcheck-http-backend`; a future step editor imports
 * the same schemas, so the stored shape and the editor can never drift.
 */
import { pluginMetadata } from "./plugin-metadata";
import { z } from "zod";
import {
  RULE_ID_MAX,
  RuleExpectedTypeSchema,
  RuleMatchModeSchema,
  RuleOperatorSchema,
  RuleSeveritySchema,
  configString,
  defineFieldKind,
} from "@checkstack/common";

// The limits mirror `@checkstack/backend-api`'s config limits (a `*-common`
// package never depends on a backend package), so the 1.0 bounds guard sees
// bounded strings and lists.
const MAX_URL_CHARS = 2048;
const MAX_REQUEST_BODY_CHARS = 100_000;
const MAX_KEY_CHARS = 256;
const MAX_VALUE_CHARS = 8192;
const MAX_LIST_ENTRIES = 100;

/** Version of the stored flow shape (`version` of the collector config). */
export const HTTP_FLOW_VERSION = 1;

/** Most steps one flow may hold. */
export const MAX_FLOW_STEPS = 25;

/** A step id: a stable slug that keys history, charts and `${{ steps.<id>.* }}`. */
export const STEP_ID_PATTERN = /^[a-z0-9_]{1,32}$/;

/** A variable name a step extracts and later steps read. */
export const VARIABLE_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

export const HTTP_STEP_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;
export type HttpStepMethod = (typeof HTTP_STEP_METHODS)[number];

/** Where an extracted value is read from. */
export const EXTRACT_SOURCES = ["jsonPath", "header", "regex", "cookie"] as const;
export type ExtractSource = (typeof EXTRACT_SOURCES)[number];

/** Variable names that read like credentials. */
const SENSITIVE_NAME = /token|secret|passw|passwd|key|auth|credential|session|csrf|xsrf|jwt|bearer|cookie/i;

/**
 * Whether an extracted value is masked in captures unless the step says
 * otherwise: header and cookie values always, and any value whose variable name
 * reads like a credential (`token`, `session_id`, `api_key`, ...).
 */
export function isSensitiveByDefault({
  from,
  variable,
}: {
  from: ExtractSource;
  variable: string;
}): boolean {
  return from === "header" || from === "cookie" || SENSITIVE_NAME.test(variable);
}

/** An expected value: bounded and described, like every stored config field. */
const stepValueSchema = z
  .union([
    z.string().max(2000).describe("Text value."),
    z.number().min(-1e9).max(1e9).describe("Numeric value."),
    z.boolean().describe("True or false."),
    z.null().describe("Null."),
  ])
  .describe("Expected value. Omit for operators without one.");

export const extractSchema = z.object({
  from: z
    .enum(EXTRACT_SOURCES)
    .describe(
      "Where to read the value: jsonPath (response JSON body), header (response header), regex (response body text; first capture group or the whole match) or cookie (a cookie the server set).",
    ),
  expression: z
    .string()
    .min(1)
    .max(500)
    .describe(
      "A JSONPath such as $.token, a header name, a regular expression, or a cookie name.",
    ),
  variable: z
    .string()
    .max(64)
    .regex(VARIABLE_NAME_PATTERN, "Use letters, digits and underscores")
    .describe("Variable name later steps read as ${{ steps.<step id>.<variable> }}."),
  sensitive: z
    .boolean()
    .optional()
    .describe(
      "Mask this value in captures and traces. Header and cookie values, and variables named like a credential (token, secret, key, session, ...), are masked unless this is false.",
    ),
});
export type FlowExtract = z.infer<typeof extractSchema>;

/** The per-step result fields a step assertion may read. */
export const STEP_ASSERTION_FIELDS = [
  "statusCode",
  "responseTimeMs",
  "ok",
  "bodyLength",
  "body",
  "headers",
] as const;
export type StepAssertionField = (typeof STEP_ASSERTION_FIELDS)[number];

/** A step assertion: the standard assertion operators on one step's response. */
export const stepAssertionSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(RULE_ID_MAX)
    .optional()
    .describe("Stable rule id the step editor keeps while you edit. Omit for a new rule."),
  field: z
    .enum(STEP_ASSERTION_FIELDS)
    .describe(
      "What to check: statusCode, responseTimeMs, ok (2xx or 3xx), bodyLength, body (text, or a JSON field with jsonPath) or headers (with a jsonPath such as $[\"content-type\"]).",
    ),
  jsonPath: z
    .string()
    .max(500)
    .optional()
    .describe("JSONPath into the body (JSON) or the headers."),
  operator: RuleOperatorSchema.describe(
    "Worded comparison: equals, notEquals, lessThan, contains, notContains, matches, exists, isTrue, ...",
  ),
  value: stepValueSchema.optional(),
  expectedType: RuleExpectedTypeSchema.optional(),
  match: RuleMatchModeSchema.optional(),
  index: z
    .number()
    .int()
    .min(0)
    .max(100_000)
    .optional()
    .describe("Item index for match: index."),
  optional: z
    .boolean()
    .optional()
    .describe("Skip the rule instead of failing when the field is not present."),
  severity: RuleSeveritySchema.optional(),
});
export type StepAssertion = z.infer<typeof stepAssertionSchema>;

export const requestStepSchema = z.object({
  type: z.literal("request").describe("Step type."),
  id: z
    .string()
    .max(32)
    .regex(STEP_ID_PATTERN, "Use 1 to 32 characters: a-z, 0-9 and underscore")
    .describe("Stable step id (a-z, 0-9, _). It keys history and ${{ steps.<id>.<variable> }}."),
  name: z.string().min(1).max(100).describe("Readable step name, e.g. Log in."),
  method: z.enum(HTTP_STEP_METHODS).default("GET").describe("HTTP method."),
  // The check's token, password and client certificate go to this address. The
  // runner renders it and compares it with the allowed hosts itself.
  url: configString({ "x-step-destination": true })
    .min(1)
    .max(MAX_URL_CHARS)
    .describe(
      "Full URL. May contain ${{ steps.<id>.<variable> }} (URL-encoded when substituted), ${{ env.NAME }} and {{ environment.* }}.",
    ),
  headers: z
    .array(
      z.object({
        name: z.string().min(1).max(MAX_KEY_CHARS).describe("Header name."),
        value: z
          .string()
          .max(MAX_VALUE_CHARS)
          .describe("Header value. May contain ${{ steps.<id>.<variable> }} and ${{ env.NAME }}."),
      }),
    )
    .max(MAX_LIST_ENTRIES)
    .optional()
    .describe("Request headers (at most 100)."),
  body: z
    .string()
    .max(MAX_REQUEST_BODY_CHARS)
    .optional()
    .describe("Request body. May contain ${{ steps.<id>.<variable> }} and ${{ env.NAME }}."),
  delayBeforeMs: z
    .number()
    .int()
    .min(0)
    .max(60_000)
    .optional()
    .describe("Wait this long before sending the request (counts against the flow timeout)."),
  timeout: z
    .number()
    .int()
    .min(100)
    .max(600_000)
    .optional()
    .describe("Most time this request may take, in milliseconds. Never more than what is left of the flow timeout."),
  extract: z
    .array(extractSchema)
    .max(20)
    .optional()
    .describe("Values to read from the response for later steps."),
  assertions: z
    .array(stepAssertionSchema)
    .max(50)
    .optional()
    .describe(
      "Checks on this step's response. A step with none must answer 2xx or 3xx.",
    ),
});
export type RequestStep = z.infer<typeof requestStepSchema>;

/** A flow step: a discriminated union on `type`, so more step kinds can join. */
export const flowStepSchema = z.discriminatedUnion("type", [requestStepSchema]);
export type FlowStep = z.infer<typeof flowStepSchema>;

// ============================================================================
// VARIABLE REFERENCES
// ============================================================================

/** One `${{ ... }}` reference found in a step field. */
export type FlowReference =
  | { kind: "step"; stepId: string; variable: string; raw: string }
  | { kind: "env"; name: string; raw: string };

const REFERENCE_PATTERN =
  /\$\{\{\s*(?:steps\.([a-z0-9_]{1,32})\.([A-Za-z_][A-Za-z0-9_]{0,63})|env\.([A-Za-z_][A-Za-z0-9_]{0,63}))\s*\}\}/g;

/** Every runtime reference in a text, in order. */
export function findReferences({ text }: { text: string }): FlowReference[] {
  const found: FlowReference[] = [];
  for (const match of text.matchAll(REFERENCE_PATTERN)) {
    const [raw, stepId, variable, envName] = match;
    if (stepId !== undefined && variable !== undefined) {
      found.push({ kind: "step", stepId, variable, raw });
    } else if (envName !== undefined) {
      found.push({ kind: "env", name: envName, raw });
    }
  }
  return found;
}

/** A text cut into literal runs and runtime references, in order. */
export type ReferenceSegment =
  | { kind: "literal"; text: string }
  | { kind: "reference"; reference: FlowReference };

/**
 * Cut a text at its runtime references, so a caller can treat the literal
 * runs (render environment templates, say) and the references (substitute and
 * encode) differently, and a substituted value is never re-interpreted.
 */
export function splitReferences({ text }: { text: string }): ReferenceSegment[] {
  const segments: ReferenceSegment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(REFERENCE_PATTERN)) {
    const [raw, stepId, variable, envName] = match;
    const start = match.index ?? 0;
    if (start > cursor) {
      segments.push({ kind: "literal", text: text.slice(cursor, start) });
    }
    const reference: FlowReference =
      stepId !== undefined && variable !== undefined
        ? { kind: "step", stepId, variable, raw }
        : { kind: "env", name: envName ?? "", raw };
    segments.push({ kind: "reference", reference });
    cursor = start + raw.length;
  }
  if (cursor < text.length) {
    segments.push({ kind: "literal", text: text.slice(cursor) });
  }
  return segments;
}

/**
 * Replace each runtime reference in `text`. `resolve` returns the value, or
 * `undefined` for an unknown reference (left in place); `encode` is applied to
 * every substituted value (URLs encode, headers and bodies do not).
 */
export function replaceReferences({
  text,
  resolve,
  encode = (value) => value,
}: {
  text: string;
  resolve: (reference: FlowReference) => string | undefined;
  encode?: (value: string) => string;
}): string {
  return text.replaceAll(REFERENCE_PATTERN, (...args: unknown[]) => {
    const raw = args[0] as string;
    const stepId = args[1] as string | undefined;
    const variable = args[2] as string | undefined;
    const envName = args[3] as string | undefined;
    const reference: FlowReference =
      stepId !== undefined && variable !== undefined
        ? { kind: "step", stepId, variable, raw }
        : { kind: "env", name: envName ?? "", raw };
    const value = resolve(reference);
    return value === undefined ? raw : encode(value);
  });
}

/** A header name is an RFC 9110 token. */
export const HEADER_NAME_PATTERN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

/** A `${{ secrets.NAME }}` reference: never resolved inside a flow step. */
const SECRETS_REFERENCE = /\$\{\{\s*secrets\./;

/** The text fields of a step a reference may appear in, with their issue paths. */
function stepTextFields({
  step,
  stepIndex,
}: {
  step: RequestStep;
  stepIndex: number;
}): Array<{ text: string; path: Array<string | number> }> {
  const fields: Array<{ text: string; path: Array<string | number> }> = [
    { text: step.url, path: [stepIndex, "url"] },
  ];
  for (const [headerIndex, header] of (step.headers ?? []).entries()) {
    fields.push({
      text: header.value,
      path: [stepIndex, "headers", headerIndex, "value"],
    });
  }
  if (step.body !== undefined) {
    fields.push({ text: step.body, path: [stepIndex, "body"] });
  }
  return fields;
}

/** One problem found by {@link validateFlowSteps}. */
export interface FlowIssue {
  path: Array<string | number>;
  message: string;
}

/**
 * Static checks a zod shape cannot express: unique step ids, unique variable
 * names per step, and every `${{ steps.<id>.<variable> }}` pointing at a
 * variable an EARLIER step extracts. `${{ secrets.* }}` is refused: secrets
 * reach a flow through the collector's secret mapping and `${{ env.NAME }}`.
 */
export function validateFlowSteps({
  steps,
}: {
  steps: ReadonlyArray<FlowStep>;
}): FlowIssue[] {
  const issues: FlowIssue[] = [];
  const declared = new Map<string, Set<string>>();
  const seenIds = new Set<string>();
  for (const [stepIndex, step] of steps.entries()) {
    if (seenIds.has(step.id)) {
      issues.push({
        path: [stepIndex, "id"],
        message: `Step id "${step.id}" is used twice. Ids must be unique.`,
      });
    }
    for (const [headerIndex, header] of (step.headers ?? []).entries()) {
      if (!HEADER_NAME_PATTERN.test(header.name)) {
        issues.push({
          path: [stepIndex, "headers", headerIndex, "name"],
          message: `"${header.name}" is not a valid header name.`,
        });
      }
      if (/[\r\n]/.test(header.value)) {
        issues.push({
          path: [stepIndex, "headers", headerIndex, "value"],
          message: "A header value must not contain a line break.",
        });
      }
    }
    for (const { text, path } of stepTextFields({ step, stepIndex })) {
      if (SECRETS_REFERENCE.test(text)) {
        issues.push({
          path,
          message:
            "Do not use ${{ secrets.NAME }} in a step. Map the secret in the flow's secrets and write ${{ env.NAME }}.",
        });
      }
      for (const reference of findReferences({ text })) {
        if (reference.kind !== "step") continue;
        const variables = declared.get(reference.stepId);
        if (!variables) {
          issues.push({
            path,
            message: seenIds.has(reference.stepId)
              ? `Step "${reference.stepId}" extracts no variable "${reference.variable}".`
              : `${reference.raw} refers to step "${reference.stepId}", which does not run before this step.`,
          });
        } else if (!variables.has(reference.variable)) {
          issues.push({
            path,
            message: `Step "${reference.stepId}" extracts no variable "${reference.variable}".`,
          });
        }
      }
    }
    const names = new Set<string>();
    for (const [extractIndex, extract] of (step.extract ?? []).entries()) {
      if (names.has(extract.variable)) {
        issues.push({
          path: [stepIndex, "extract", extractIndex, "variable"],
          message: `Variable "${extract.variable}" is extracted twice in this step.`,
        });
      }
      names.add(extract.variable);
    }
    seenIds.add(step.id);
    declared.set(step.id, names);
  }
  return issues;
}

/** The steps list as stored: bounded, with the static checks applied. */
export const flowStepsSchema = z
  .array(flowStepSchema)
  .min(1)
  .max(MAX_FLOW_STEPS)
  .superRefine((steps, context) => {
    for (const issue of validateFlowSteps({ steps })) {
      context.addIssue({ code: "custom", message: issue.message, path: issue.path });
    }
  });

/**
 * The editor kind of the `steps` field. A frontend contributes a renderer for
 * it through `FieldRendererSlot`; without one the form shows the JSON editor.
 */
export const httpStepsKind = defineFieldKind({
  plugin: pluginMetadata,
  id: "steps",
  valueSchema: flowStepsSchema,
  fallback: "json",
});
