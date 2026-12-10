import { z } from "zod";
import { ResourceIdSchema } from "@checkstack/common";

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
    .describe("One part of the filter, e.g. trigger.payload.severity == \"high\"."),
  passed: z.boolean().optional().describe("Whether this part held. Absent when it could not be evaluated."),
  actual: z
    .string()
    .optional()
    .describe("The value the left-hand side actually had, as text."),
  error: z.string().optional(),
});
export type ExplanationClause = z.infer<typeof ExplanationClauseSchema>;

export const ExplanationItemSchema = z.object({
  kind: z.enum(["run", "trigger", "filter", "condition", "step"]),
  tone: ExplanationToneSchema,
  title: z.string().describe("One short line."),
  detail: z.string().optional().describe("Plain-language explanation."),
  suggestion: z
    .string()
    .optional()
    .describe("What to try next to fix it."),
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
    "failed",
    "cancelled",
    "running",
    "waiting",
    "skipped",
  ]),
  headline: z.string().describe("The whole run in one sentence."),
  items: z.array(ExplanationItemSchema).describe("Ordered: trigger, filter, conditions, then each step."),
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
});

export const EventCheckTriggerSchema = z.object({
  triggerId: z.string(),
  event: z.string(),
  matched: z.boolean().describe("The event would pass this trigger's gates."),
  items: z.array(ExplanationItemSchema),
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
      config: z.record(z.string(), z.unknown()).default({}),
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
  triggerEvent: z
    .string()
    .max(200)
    .optional()
    .describe("Qualified trigger event id, used for the schema example when there is no real run."),
});

export const ExampleScopeResultSchema = z.object({
  source: z.enum(["last-run", "sample", "none"]),
  runAt: z.coerce.date().optional().describe('When the run happened: label values "from last run at <time>".'),
  trigger: z.object({
    event: z.string(),
    payload: z.record(z.string(), z.unknown()),
  }),
  artifacts: z.record(z.string(), z.unknown()),
});
export type ExampleScopeResult = z.infer<typeof ExampleScopeResultSchema>;
