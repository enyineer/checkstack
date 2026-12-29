import { z } from "zod";
import { RunSubjectSchema } from "./run-subject";
import { actionConfigSchema } from "./schemas";
import { ResourceIdSchema } from "@checkstack/common";
import { ExplanationPartsSchema } from "./explanation-text";

/**
 * Wire shapes for the plain-language run / event explanations, the
 * single-step test and the example values the editor seeds its pickers with.
 * Defined once here: the backend builds them, the run page, the editor and the
 * AI tools all read the same objects.
 */

export const ExplanationToneSchema = z.enum(["ok", "info", "warn", "error"]);
export type ExplanationTone = z.infer<typeof ExplanationToneSchema>;

export const ExplanationClauseSchema = z.object({
  expression: z
    .string()
    .describe("What this part asks for, e.g. severity is \"high\"."),
  code: z
    .string()
    .optional()
    .describe("The expression as written in the automation, when `expression` words it for a reader."),
  passed: z.boolean().optional().describe("Whether this part held. Absent when it could not be evaluated."),
  actual: z
    .string()
    .optional()
    .describe("The value the left-hand side actually had, as text."),
  expected: z
    .string()
    .optional()
    .describe(
      "What the part asks for, as text, e.g. \"above 500\". Only set where `expression` does not already say it.",
    ),
  detail: z
    .string()
    .optional()
    .describe(
      "Extra context for this part, e.g. which clock and timezone a time condition used. Moments are in UTC.",
    ),
  detailParts: ExplanationPartsSchema.optional(),
  depth: z
    .number()
    .int()
    .min(0)
    .max(32)
    .optional()
    .describe(
      "Nesting level in a structured condition (0 = top). A part is a child of the closest earlier part with a smaller depth; all / any / not groups head their children. Absent means 0.",
    ),
  error: z.string().optional(),
});
export type ExplanationClause = z.infer<typeof ExplanationClauseSchema>;

export const ExplanationItemSchema = z.object({
  kind: z.enum(["run", "trigger", "filter", "condition", "step"]),
  tone: ExplanationToneSchema,
  title: z.string().describe("One short line. Moments are in UTC."),
  titleParts: ExplanationPartsSchema.optional(),
  detail: z.string().optional().describe("Plain-language explanation. Moments are in UTC."),
  detailParts: ExplanationPartsSchema.optional(),
  suggestion: z
    .string()
    .optional()
    .describe("What to try next to fix it."),
  error: z
    .string()
    .optional()
    .describe("The error as the step got it, when `detail` words it for a reader."),
  clauses: z
    .array(ExplanationClauseSchema)
    .optional()
    .describe("Filter / condition parts with actual versus expected values."),
  actionPath: z
    .string()
    .optional()
    .describe("Run step path this item explains, e.g. actions[0]."),
});
export type ExplanationItem = z.infer<typeof ExplanationItemSchema>;

export const RunExplanationSchema = z.object({
  verdict: z.enum([
    "succeeded",
    "finished_with_errors",
    "failed",
    "cancelled",
    "running",
    "waiting",
    "skipped",
  ]),
  headline: z.string().describe("The whole run in one sentence."),
  items: z.array(ExplanationItemSchema).describe("Ordered: trigger, filter, conditions, then each step."),
  subject: RunSubjectSchema.optional().describe(
    "The systems the run is about (\"This run's system\"), as stored with the run. Absent for runs from before subjects existed.",
  ),
});
export type RunExplanation = z.infer<typeof RunExplanationSchema>;

export const ExplainRunInputSchema = z.object({
  runId: ResourceIdSchema.describe("Id of the run to explain."),
  automationId: ResourceIdSchema.describe("Id of the automation that owns the run."),
});

// ─── "Why did it not fire?" ──────────────────────────────────────────────

export const CheckEventInputSchema = z.object({
  automationId: ResourceIdSchema.describe("Automation whose triggers to check the event against."),
  triggerId: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe("Only check this trigger. Defaults to every trigger."),
  runId: ResourceIdSchema.optional().describe(
    "Use the payload of this earlier run as the event.",
  ),
  payload: z
    .record(z.string(), z.unknown())
    .optional()
    .describe(
      "The event payload to check. Omit to use the automation's most recent real event, or an example built from the trigger's schema when it never ran.",
    ),
  member: z
    .object({
      systemId: ResourceIdSchema.describe("A system in the outcome trigger's target."),
      environmentId: ResourceIdSchema.optional().describe(
        "Pick this environment slice of the system (per-environment outcomes such as health).",
      ),
    })
    .optional()
    .describe(
      "Outcome triggers only: check the event the outcome would see for this member, built from the member's current state and its last recorded change (prev -> next). Overrides payload / runId.",
    ),
});

export const OutcomeMemberVerdictSchema = z.object({
  instanceId: z.string().describe("What was checked, e.g. a system id or system::environment."),
  systemIds: z.array(z.string()),
  name: z.string().optional().describe("Display name of the instance's system, when the reader can see it."),
  inTarget: z.boolean(),
  holds: z.boolean().optional().describe("Whether the outcome holds for the instance now (state outcomes)."),
  reason: z.string().describe("Why the member is in or out of the target, e.g. In group Payments."),
});
export type OutcomeMemberVerdict = z.infer<typeof OutcomeMemberVerdictSchema>;

/** The outcome gate of one outcome trigger, step by step. */
export const OutcomeCheckSchema = z.object({
  outcomeId: z.string(),
  behavior: z.enum(["each", "first", "all"]),
  member: OutcomeMemberVerdictSchema.optional().describe("The member the event is about (behavior each, or the event's member)."),
  edge: z
    .object({
      before: z.boolean().optional(),
      after: z.boolean().optional(),
      verdict: z.enum(["rising", "falling", "unchanged", "matched", "not-matched", "unknown"]),
    })
    .optional()
    .describe("The outcome before and after the change: rising fires (each)."),
  aggregate: z
    .object({
      holding: z.number().int(),
      total: z.number().int(),
      met: z.boolean(),
      latched: z.boolean().describe("Already fired for this period; re-arms when no longer met."),
    })
    .optional()
    .describe("behavior first / all: how many targeted instances hold now."),
  members: z
    .array(OutcomeMemberVerdictSchema)
    .optional()
    .describe("behavior first / all: per-member verdicts (at most 50)."),
});
export type OutcomeCheck = z.infer<typeof OutcomeCheckSchema>;

export const EventCheckTriggerSchema = z.object({
  triggerId: z.string(),
  event: z.string(),
  matched: z.boolean().describe("The event would pass this trigger's gates."),
  items: z.array(ExplanationItemSchema),
  outcome: OutcomeCheckSchema.optional().describe(
    "Outcome triggers only: target membership, the edge, and the behavior (holding / total, latch).",
  ),
});

export const EventCheckResultSchema = z.object({
  source: z
    .enum(["provided", "last-run", "run", "sample"])
    .describe("Where the event payload came from."),
  eventAt: z.coerce.date().optional().describe("When the real event happened (last-run / run)."),
  payload: z.record(z.string(), z.unknown()),
  headline: z.string(),
  wouldFire: z.boolean().describe("At least one trigger matches AND every pre-run condition holds."),
  triggers: z.array(EventCheckTriggerSchema),
  conditions: z.array(ExplanationItemSchema),
});
export type EventCheckResult = z.infer<typeof EventCheckResultSchema>;

// ─── Single-step test ────────────────────────────────────────────────────

export const StepTestContextSchema = z.object({
  trigger: z
    .object({
      event: z.string().max(200).default(""),
      payload: z.record(z.string(), z.unknown()).default({}),
    })
    .default({ event: "", payload: {} }),
  artifacts: z
    .record(z.string(), z.unknown())
    .default({})
    .describe("Outputs of earlier steps, keyed by action id / artifact type."),
  var: z.record(z.string(), z.unknown()).default({}),
});
export type StepTestContext = z.infer<typeof StepTestContextSchema>;

export const StepTestModeSchema = z.enum(["preview", "dryRun", "execute"]);

export const StepTestInputSchema = z.object({
  automationId: ResourceIdSchema.describe("Automation the step belongs to (its service account runs the test)."),
  action: z
    .object({
      action: z.string().min(1).max(200).describe("Qualified action id, e.g. integration-jira.create_issue."),
      config: actionConfigSchema().default({}),
    })
    .describe("The provider action to test, as written in the automation."),
  context: StepTestContextSchema.default({
    trigger: { event: "", payload: {} },
    artifacts: {},
    var: {},
  }),
  mode: StepTestModeSchema.default("preview").describe(
    "preview renders the inputs only. dryRun asks the action to simulate (only actions with supportsDryRun). execute really runs it and needs confirm: true.",
  ),
  confirm: z
    .boolean()
    .default(false)
    .describe("Must be true for mode execute: the step has real side effects."),
});

export const StepTestResultSchema = z.object({
  mode: StepTestModeSchema,
  executed: z.boolean().describe("The action's execute / dryRun function actually ran."),
  supportsDryRun: z.boolean(),
  renderedConfig: z
    .record(z.string(), z.unknown())
    .optional()
    .describe("Exactly what the action would receive. Secret fields stay as references."),
  success: z.boolean().optional(),
  artifact: z.unknown().optional(),
  artifactError: z
    .string()
    .optional()
    .describe(
      "Only for mode execute: the action ran, but its artifact does not match its artifact type. A real run fails the step with this error. Nothing was recorded.",
    ),
  dryRun: z
    .object({
      summary: z.string().describe("What the step would do if it ran for real."),
      payload: z
        .unknown()
        .optional()
        .describe(
          "The exact request, payload or entity diff that would be sent or written (secrets redacted), or the list of problems that would make the step fail.",
        ),
    })
    .optional()
    .describe("Only for mode dryRun: the simulated outcome. Nothing was changed or sent."),
  message: z.string().optional(),
  error: z.string().optional(),
  needsConfirmation: z
    .boolean()
    .describe("The action has side effects and no dry run: execute needs confirm: true."),
});
export type StepTestResult = z.infer<typeof StepTestResultSchema>;

// ─── Example values for pickers ──────────────────────────────────────────

export const ExampleScopeInputSchema = z.object({
  automationId: ResourceIdSchema.optional().describe(
    "Automation being edited. Its latest run supplies the values.",
  ),
  runId: ResourceIdSchema.optional().describe(
    "Use this past run of the same automation instead of the latest one (debug from a past run). A run of another automation, or one no longer stored, falls back to the schema example and sets missingRunId.",
  ),
  triggerEvent: z
    .string()
    .max(200)
    .optional()
    .describe("Qualified trigger event id, used for the schema example when there is no real run."),
});

export const ExampleScopeResultSchema = z.object({
  source: z
    .enum(["last-run", "run", "sample", "none"])
    .describe("last-run: the latest run; run: the run picked with runId; sample: built from the trigger's schema; none: no trigger to build an example from."),
  runAt: z.coerce.date().optional().describe('When the run happened: label values "from last run at <time>".'),
  runId: z.string().optional().describe("Id of the run the values come from (source last-run or run)."),
  runStatus: z.string().optional().describe("Stored status of that run. success only means that it ran to its end: a step can still have failed."),
  missingRunId: z
    .string()
    .optional()
    .describe("Set when the requested runId is not a stored run of this automation; the values are the schema example instead."),
  trigger: z.object({
    event: z.string(),
    payload: z.record(z.string(), z.unknown()),
  }),
  artifacts: z.record(z.string(), z.unknown()),
  subject: RunSubjectSchema.optional().describe(
    "The systems the run is about (\"This run's system\"), when the values come from a run that stored one.",
  ),
});
export type ExampleScopeResult = z.infer<typeof ExampleScopeResultSchema>;
