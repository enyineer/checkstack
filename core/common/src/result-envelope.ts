/**
 * The shared result envelope: ONE serializable shape for every "test" and
 * "run" result on the platform (a health check run, "Test now", a script test,
 * an automation step test, a connection test, ...). Backends map their output
 * into it with a pure, tested `to*ResultEnvelope` function in their own
 * `*-common`; `ResultViewer` (`@checkstack/ui`) renders it; AI tools return
 * it, so agents read the same verdict, summary and rule outcomes a user sees.
 *
 * The envelope knows nothing about health checks: rules, timings and
 * transport stages are generic.
 */
import { z } from "zod";
import { AssertableFieldDtoSchema } from "./assertions/collector-result";
import { RuleOperatorSchema, RuleSeveritySchema, RuleValueSchema } from "./assertions/model";

/** Overall verdict of a result. */
export const ResultVerdictSchema = z.enum([
  "passed",
  "degraded",
  "failed",
  "transportFailure",
  "error",
]);
export type ResultVerdict = z.infer<typeof ResultVerdictSchema>;

/**
 * The ONE word for each verdict of a run or test result, everywhere a run is
 * shown (run lists, run detail, a check's latest runs, filters, charts). A
 * run is an event, so it reads Passed / Failed; a system or check is a state
 * and reads `STATUS_WORD` (Up / Down). `scripts/status-glossary.test.ts`
 * fails on a hand-written "Healthy" / "Unhealthy" label (UX re-check M1).
 */
export const RESULT_VERDICT_WORD: Readonly<Record<ResultVerdict, string>> = {
  passed: "Passed",
  degraded: "Degraded",
  failed: "Failed",
  transportFailure: "Could not complete",
  error: "Rule error",
};

/** Transport stages, in order. */
export const TRANSPORT_STAGES = ["dns", "connect", "tls", "request", "response"] as const;
export const TransportStageIdSchema = z.enum(TRANSPORT_STAGES);
export type TransportStageId = z.infer<typeof TransportStageIdSchema>;

export const TRANSPORT_STAGE_LABELS: Record<TransportStageId, string> = {
  dns: "DNS",
  connect: "Connect",
  tls: "TLS",
  request: "Request",
  response: "Response",
};

export const ResultStageStepSchema = z.object({
  id: z.string().max(50),
  label: z.string().max(100),
  status: z.enum(["ok", "failed", "notReached", "skipped"]),
  durationMs: z.number().optional(),
});
export type ResultStageStep = z.infer<typeof ResultStageStepSchema>;

/** Where a transport failure happened (stepper + raw error). */
export const ResultStageSchema = z.object({
  steps: z.array(ResultStageStepSchema).max(20),
  rawError: z.string().max(20_000).optional(),
});
export type ResultStage = z.infer<typeof ResultStageSchema>;

/** One timing phase (waterfall row). */
export const ResultTimingPhaseSchema = z.object({
  id: z.string().max(50),
  label: z.string().max(100),
  ms: z.number(),
  /** Measured on a parallel probe or derived, not on the request itself. */
  estimated: z.boolean().optional(),
});
export const ResultTimingsSchema = z.object({
  phases: z.array(ResultTimingPhaseSchema).max(20),
  totalMs: z.number().optional(),
});
export type ResultTimings = z.infer<typeof ResultTimingsSchema>;

/** A captured body (response body, file, payload text). */
export const ResultBodySectionSchema = z.object({
  kind: z.literal("body"),
  id: z.string().max(100),
  label: z.string().max(100),
  contentType: z.string().max(200).optional(),
  /** The text as received (possibly truncated), or base64 when `binary`. */
  text: z.string(),
  /** Real size in bytes of the whole body as received. */
  byteLength: z.number().int().min(0),
  /** Bytes kept when the body was cut (absent when complete). */
  truncatedAt: z.number().int().min(0).optional(),
  /** Binary content: `text` is base64 of the first bytes; never rendered as text. */
  binary: z.boolean().optional(),
  /**
   * Set when the content could not be captured: the sentence that says why
   * ("No screenshot: larger than the 150 KB limit"). `text` is empty and the
   * viewer shows a placeholder where the content would have been.
   */
  omitted: z.string().max(400).optional(),
});
export type ResultBodySection = z.infer<typeof ResultBodySectionSchema>;

/** Header-like name/value pairs (sensitive values already masked). */
export const ResultHeadersSectionSchema = z.object({
  kind: z.literal("headers"),
  id: z.string().max(100),
  label: z.string().max(100),
  entries: z.array(z.tuple([z.string(), z.string()])).max(500),
  /** Names whose values were masked server-side. */
  masked: z.array(z.string()).max(100).optional(),
});
export type ResultHeadersSection = z.infer<typeof ResultHeadersSectionSchema>;

/** A structured value (return value, result fields, artifact, payload). */
export const ResultValueSectionSchema = z.object({
  kind: z.literal("value"),
  id: z.string().max(100),
  label: z.string().max(100),
  value: z.unknown(),
});
export type ResultValueSection = z.infer<typeof ResultValueSectionSchema>;

/** A text stream (stdout, stderr, log). */
export const ResultStreamSectionSchema = z.object({
  kind: z.literal("stream"),
  id: z.string().max(100),
  label: z.string().max(100),
  stream: z.enum(["stdout", "stderr", "log"]),
  text: z.string(),
  truncatedAt: z.number().int().min(0).optional(),
});
export type ResultStreamSection = z.infer<typeof ResultStreamSectionSchema>;

export const ResultSectionSchema = z.discriminatedUnion("kind", [
  ResultBodySectionSchema,
  ResultHeadersSectionSchema,
  ResultValueSectionSchema,
  ResultStreamSectionSchema,
]);
export type ResultSection = z.infer<typeof ResultSectionSchema>;

/** A rule outcome as shown (serializable; `actual` is display text). */
export const ResultRuleOutcomeSchema = z.object({
  ruleId: z.string(),
  groupId: z.string().optional(),
  field: z.string(),
  jsonPath: z.string().optional(),
  operator: RuleOperatorSchema,
  value: RuleValueSchema.optional(),
  state: z.enum(["pass", "fail", "skipped", "error"]),
  reason: z.string().optional(),
  /** Observed value as display text (strings JSON-quoted), truncated. */
  actual: z.string().optional(),
  actualType: z
    .enum(["string", "number", "boolean", "null", "array", "object"])
    .optional(),
  /** Where the observed value lives, to highlight it in place. */
  location: z
    .object({ sectionId: z.string(), path: z.string() })
    .optional(),
  message: z.string().optional(),
  /** Label of the result field, e.g. "Response time". */
  label: z.string().optional(),
  /** Unit of the result field, e.g. "ms". */
  unit: z.string().optional(),
  /** How a multi-value JSONPath is matched, so the sentence says "every value of ...". */
  match: z.enum(["every", "any", "none", "index"]).optional(),
  /** The item a `match: "index"` rule reads. */
  index: z.number().int().min(0).optional(),
  /** Item (collector entry) the rule belongs to, when a result has several. */
  itemId: z.string().optional(),
  itemLabel: z.string().optional(),
  /** Top-level rules only: the severity a failure sets. */
  severity: RuleSeveritySchema.optional(),
  /** The rule comes from the item's own settings (a step's checks), not from the rules somebody wrote. */
  derived: z.boolean().optional(),
});
export type ResultRuleOutcome = z.infer<typeof ResultRuleOutcomeSchema>;

export const ResultGroupOutcomeSchema = z.object({
  groupId: z.string(),
  mode: z.enum(["all", "any", "none"]),
  label: z.string().optional(),
  severity: RuleSeveritySchema,
  state: z.enum(["pass", "fail", "skipped", "error"]),
  message: z.string().optional(),
  itemId: z.string().optional(),
  /** See the rule outcome's `derived`. */
  derived: z.boolean().optional(),
});
export type ResultGroupOutcome = z.infer<typeof ResultGroupOutcomeSchema>;

/** The envelope. */
export const ResultEnvelopeSchema = z.object({
  verdict: ResultVerdictSchema,
  /** One-line, plain-language why. */
  summary: z.string().max(2000),
  durationMs: z.number().optional(),
  /** ISO timestamp of when the result was produced. */
  at: z.string().optional(),
  /** Where it ran ("Local", a satellite). */
  location: z.object({ id: z.string().optional(), label: z.string() }).optional(),
  environment: z.object({ id: z.string(), label: z.string() }).optional(),
  stage: ResultStageSchema.optional(),
  timings: ResultTimingsSchema.optional(),
  sections: z.array(ResultSectionSchema).max(50),
  rules: z.array(ResultRuleOutcomeSchema).max(1000).optional(),
  groups: z.array(ResultGroupOutcomeSchema).max(200).optional(),
  /** Rule / group ids whose failure set the verdict. */
  decidedBy: z.array(z.string()).max(200).optional(),
  /**
   * Items (e.g. check items) that could not complete, with their own why
   * (a script that returned `success: false`, threw or did not compile).
   * Their rules were not graded; each one fails the result on its own.
   */
  itemErrors: z
    .array(
      z.object({
        itemId: z.string(),
        itemLabel: z.string().optional(),
        /** What several of these items are called: "requests". */
        itemNoun: z.string().optional(),
        message: z.string().max(2000),
      }),
    )
    .max(50)
    .optional(),
  /** How many items (check items) ran, failed ones included. */
  itemCount: z.number().int().nonnegative().optional(),
  /** Fields a value pick may target (pick mode), per section id. */
  assertable: z
    .array(AssertableFieldDtoSchema.extend({ sectionId: z.string().optional() }))
    .max(500)
    .optional(),
});
export type ResultEnvelope = z.infer<typeof ResultEnvelopeSchema>;

/** Build a passed/failed envelope for a simple pass/fail test (connections). */
export function simpleTestEnvelope({
  success,
  message,
  durationMs,
  details,
}: {
  success: boolean;
  message: string;
  durationMs?: number;
  details?: unknown;
}): ResultEnvelope {
  return {
    verdict: success ? "passed" : "failed",
    summary: message,
    ...(durationMs === undefined ? {} : { durationMs }),
    sections:
      details === undefined
        ? []
        : [{ kind: "value", id: "details", label: "Details", value: details }],
  };
}

/** Build the stage stepper for a failure at `failedAt`. */
export function transportStageSteps({
  failedAt,
  rawError,
  reached = TRANSPORT_STAGES,
}: {
  failedAt: TransportStageId;
  rawError?: string;
  /** Stages this transport has, in order (e.g. no TLS for plain HTTP). */
  reached?: ReadonlyArray<TransportStageId>;
}): ResultStage {
  const failedIndex = reached.indexOf(failedAt);
  return {
    steps: reached.map((id, index) => ({
      id,
      label: TRANSPORT_STAGE_LABELS[id],
      status:
        failedIndex === -1
          ? "notReached"
          : index < failedIndex
            ? "ok"
            : index === failedIndex
              ? "failed"
              : "notReached",
    })),
    ...(rawError ? { rawError } : {}),
  };
}
