import { withoutSizeLimits } from "./size-limits";
import { z } from "zod";
import {
  ActorSchema,
  ResourceIdSchema,
  defineConfigRegistry,
  registryConfig,
  wholeValue,
  requiredMessage,
} from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { collectExpressionDelimiterIssues } from "./expression-validation";
import {
  ConditionMatchSchema,
  TargetDimensionSchema,
  TargetSchema,
  TriggerBehaviorSchema,
} from "./target-schema";
import {
  RunSubjectSchema,
  TriggerSubjectProvisionSchema,
} from "./run-subject";

/**
 * Schemas for the Automation platform.
 *
 * The data model mirrors Home Assistant's automation editor:
 *
 *   - An **automation** has a list of **triggers** (event entry points),
 *     optional **conditions** that gate the whole run, and a list of
 *     **actions** (the work to do).
 *   - Each action is one of nine primitive types. The discriminator is the
 *     presence of a key (`action`, `choose`, `parallel`, `delay`, `repeat`,
 *     `variables`, `condition`, `stop`, `wait_for_trigger`) — there's no
 *     `kind:` field.
 *   - Conditions and templated values use the shared template engine
 *     (`@checkstack/template-engine`).
 *
 * The automation definition is the source of truth — stored as JSON in the
 * `automations.definition` column, also round-tripped from YAML in the UI.
 */

// ─── Input bounds ──────────────────────────────────────────────────────────

/** Longest bare expression or template an automation may carry. */
const EXPRESSION_MAX = 5000;
/** Longest free text (description, stop reason). */
const TEXT_MAX = 5000;
/** Longest id, event id or entity reference. */
const REF_MAX = 200;
/** Most items in one condition / action list. */
const LIST_MAX = 200;

// ─── Duration ──────────────────────────────────────────────────────────────

/**
 * A duration expressed in a single unit, or a template that renders to a
 * number of seconds. Used by a trigger's `for:` dwell (decision D1). The
 * object form is preferred for the editor's duration widget; the template
 * form is the escape hatch for computed durations.
 */
export const DurationSchema = z.union([
  z.object({ seconds: z.number().int().min(1).max(60 * 60 * 24 * 30) }),
  z.object({ minutes: z.number().int().min(1).max(60 * 24 * 30) }),
  z.object({ hours: z.number().int().min(1).max(24 * 30) }),
  z
    .object({ template: z.string().min(1).max(EXPRESSION_MAX) })
    .describe("Template rendering to a number of seconds."),
]);

export type Duration = z.infer<typeof DurationSchema>;

/**
 * Resolve a {@link Duration} to milliseconds. The template branch needs a
 * render context, so callers that may receive a template pass a
 * `renderSeconds` resolver. Returns null for an unrenderable / invalid
 * duration.
 */
export function durationToMs(
  duration: Duration,
  renderSeconds?: (template: string) => number | undefined,
): number | null {
  if ("seconds" in duration) return duration.seconds * 1000;
  if ("minutes" in duration) return duration.minutes * 60_000;
  if ("hours" in duration) return duration.hours * 3_600_000;
  const seconds = renderSeconds?.(duration.template);
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return null;
  }
  return Math.floor(seconds) * 1000;
}

// ─── Trigger ─────────────────────────────────────────────────────────────

/**
 * A trigger is an entry point for an automation. When the underlying event
 * fires (and the filter passes), the automation runs.
 *
 * - `event` is the fully-qualified event id (e.g. `incident.incident.created`).
 * - `id` is an optional discriminator the operator can reference in
 *   `choose: when` clauses (auto-derived from `event` when unique).
 * - `filter` is an optional template returning truthy/falsy to gate the
 *   trigger itself before any action runs.
 * - `config` is the trigger's own configuration — only used by triggers
 *   that need extra setup (cron pattern for `time.cron`, etc.).
 * - `for` is an optional dwell: fire only if the matched state still holds
 *   after the duration (re-confirmed at expiry, restart-safe).
 * - `window` is an optional rate/windowed-count gate: fire only when this
 *   trigger has fired (post-filter) at least `count` times within the
 *   trailing `minutes`, scoped per `contextKey`. `refire` decides whether to
 *   fire on every qualifying occurrence past the threshold (`"every"`) or
 *   only on the crossing edge (`"once"`).
 */

/**
 * Windowed-count / rate gate (decision: generic `window` block on any
 * trigger). The engine records each qualifying occurrence (after the
 * structured config gate + the operator's `filter`) in a durable append log
 * keyed `(automationId, triggerId, contextKey)` and counts rows within the
 * trailing `minutes`:
 *
 *  - `"every"` fires iff `newCount >= count` — re-fires on every occurrence
 *    while the window stays over threshold (debounce in the automation if
 *    needed).
 *  - `"once"` fires iff `newCount === count` — only on the crossing edge;
 *    re-arms naturally as old rows age out and the count re-crosses.
 *
 * where `newCount` includes the just-recorded occurrence.
 */
export const WindowSchema = z.object({
  count: z
    .number()
    .int()
    .min(1)
    .max(1000)
    .describe("Occurrences within the window that arm the trigger."),
  minutes: z
    .number()
    .int()
    .min(1)
    .max(1440)
    .describe("Trailing sliding window, in minutes, the occurrences count over."),
  refire: z
    .enum(["every", "once"])
    .default("every")
    .describe(
      "`every`: fire on every occurrence at/over the threshold. `once`: fire only on the crossing edge (re-arms as the window drains).",
    ),
  partitionBy: z
    .string()
    .trim()
    .min(1)
    .max(EXPRESSION_MAX)
    .optional()
    .describe(
      "Optional bare expression (like `filter`, no `{{ }}`) yielding the partition key the count is bucketed by. Omitted ⇒ the trigger's built-in context key (e.g. systemId). An empty/undefined result or an eval error falls back to that built-in key.",
    ),
});

export type Window = z.infer<typeof WindowSchema>;

export const TriggerSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z][a-z0-9_-]*$/i, "Trigger id must be a slug")
    .optional()
    .describe(
      "Operator-assigned discriminator. Auto-derives from event when unique.",
    ),
  event: z
    .string()
    .min(1)
    .max(REF_MAX)
    .describe("Fully qualified event id (pluginId.hookId)."),
  filter: z
    .string()
    .max(EXPRESSION_MAX)
    .optional()
    .describe(
      "Optional bare expression (no {{ }}) returning truthy/falsy. Gates the trigger before the run starts.",
    ),
  config: z
    .record(z.string(), z.unknown())
    .optional()
    .describe(
      "Per-trigger configuration (e.g. cron pattern for time.cron, interval seconds for time.interval).",
    ),
  for: DurationSchema.optional().describe(
    "Dwell: fire only if the matched state still holds after this duration. Re-confirmed at expiry, restart-safe.",
  ),
  window: WindowSchema.optional().describe(
    "Windowed-count / rate gate: fire only after this trigger has fired N times within M minutes (scoped per context key).",
  ),
  target: TargetSchema.optional().describe(
    "Outcome triggers only: the systems the outcome is about (systems, groups, environments, teams, exclude). Required for an outcome trigger, not allowed on any other trigger.",
  ),
  behavior: TriggerBehaviorSchema.optional().describe(
    "Outcome triggers only: each (default) fires per system, first when the first targeted system starts holding, all when every targeted system holds.",
  ),
});

export type Trigger = z.infer<typeof TriggerSchema>;

// ─── Condition (recursive) ────────────────────────────────────────────────

/**
 * Structured condition variants (Wave 2 Phase 16). Each evaluates over the
 * pre-resolved scope (Phase 14 `health.*`) plus a FRESH `now` computed per
 * evaluation (constraint 7 — never the frozen scope `now`).
 */

/**
 * `numeric_state` — compare a numeric `value` (a template/path string or a
 * literal number) against optional `above` / `below` bounds.
 */
export const NumericStateConditionSchema = z
  .object({
    numeric_state: z.object({
      value: z
        .union([z.string().min(1).max(EXPRESSION_MAX), z.number()])
        .describe("Template/path string or literal number to compare."),
      above: z.number().optional(),
      below: z.number().optional(),
    }),
  })
  .refine(
    (c) =>
      c.numeric_state.above !== undefined ||
      c.numeric_state.below !== undefined,
    { message: "numeric_state requires at least one of `above` / `below`" },
  );

export type NumericStateCondition = z.infer<
  typeof NumericStateConditionSchema
>;

/**
 * `time` — on-call / quiet-hours gating. `after` / `before` are `HH:mm`
 * (24h). `weekday` is a list of 0-6 (Sunday = 0). `timezone` is an IANA
 * zone (defaults to UTC).
 */
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const TimeConditionSchema = z
  .object({
    time: z.object({
      after: z
        .string()
        .max(5)
        .regex(HHMM, "Enter a time from 00:00 to 23:59, like 09:30.")
        .optional()
        .describe("Inclusive lower bound, local to `timezone`."),
      before: z
        .string()
        .max(5)
        .regex(HHMM, "Enter a time from 00:00 to 23:59, like 09:30.")
        .optional()
        .describe("Exclusive upper bound, local to `timezone`."),
      weekday: z
        .array(z.number().int().min(0).max(6))
        .min(1)
        .max(7)
        .optional()
        .describe("Allowed weekdays (0 = Sunday … 6 = Saturday)."),
      timezone: z
        .string()
        .min(1)
        .max(100)
        .optional()
        .describe("IANA timezone (e.g. `Europe/Berlin`). Defaults to UTC."),
    }),
  })
  .refine(
    (c) =>
      c.time.after !== undefined ||
      c.time.before !== undefined ||
      c.time.weekday !== undefined,
    { message: "time requires at least one of `after` / `before` / `weekday`" },
  );

export type TimeCondition = z.infer<typeof TimeConditionSchema>;

/**
 * `state` — condition-side dwell. True when `entity` (a system id) has been
 * in `status` for at least `for` (read from the pre-resolved
 * `health.*.in_status_for_ms`; NO new timer — it reads, it doesn't time).
 */
export const StateConditionSchema = z.object({
  state: z.object({
    entity: z
      .string()
      .min(1)
      .max(REF_MAX)
      .describe("System id whose live health state to read."),
    status: z
      .enum(["healthy", "degraded", "unhealthy"])
      .describe("Status the entity must currently be in."),
    for: DurationSchema.optional().describe(
      "Optional minimum dwell — the entity must have held `status` at least this long.",
    ),
  }),
});

export type StateCondition = z.infer<typeof StateConditionSchema>;

/**
 * What an outcome condition on this run's system (`target: { subject: true }`)
 * does when the run is about no system (an empty subject): `fail` (default,
 * the condition is false), `pass` (the condition is true) or `stop` (the run
 * stops without error). Applies to the outcome condition itself, before any
 * surrounding `not`.
 */
export const IfNoSubjectSchema = z
  .enum(["pass", "fail", "stop"])
  .describe(
    "Only for target subject: true. When the run is about no system: fail (default) makes the condition false, pass makes it true, stop ends the run without error. Applies before any surrounding not.",
  );

export type IfNoSubject = z.infer<typeof IfNoSubjectSchema>;

/**
 * `outcome` - an outcome condition over a target. True when the registered
 * outcome `id` holds for `any` (default) or `all` of the readable systems the
 * `target` resolves to, optionally for at least `for`. `config` carries the
 * outcome's own parameters (validated against the outcome's params schema).
 */
export const OutcomeConditionSchema = z.object({
  outcome: z.object({
    id: z
      .string()
      .min(1)
      .max(REF_MAX)
      .describe("Qualified outcome id, e.g. maintenance.maintenance_starts."),
    target: TargetSchema,
    config: z
      .record(z.string(), z.unknown())
      .optional()
      .describe("The outcome's parameters."),
    match: ConditionMatchSchema.default("any"),
    for: DurationSchema.optional().describe(
      "Optional minimum time the outcome must have held. Only for outcomes that know since when they hold.",
    ),
    ifNoSubject: IfNoSubjectSchema.optional(),
  }),
});

/** An outcome condition as authored (`match` may be omitted, meaning `any`). */
export type OutcomeCondition = z.input<typeof OutcomeConditionSchema>;

/**
 * A condition is either:
 *   - A template string that evaluates truthy/falsy,
 *   - A `{ and | or | not }` combinator wrapping nested conditions, OR
 *   - A structured variant (`numeric_state`, `time`, `state`, `outcome`).
 *
 * Recursive — uses `z.lazy` for the combinator branches. The raw template
 * string stays the escape hatch for anything the structured variants don't
 * cover.
 */
export type ConditionInput =
  | string
  | { and: ConditionInput[] }
  | { or: ConditionInput[] }
  | { not: ConditionInput }
  | NumericStateCondition
  | TimeCondition
  | StateCondition
  | OutcomeCondition;

export const ConditionSchema: z.ZodType<ConditionInput> = z.lazy(() =>
  z.union([
    z
      .string()
      .min(1)
      .max(EXPRESSION_MAX)
      .describe(
        "Bare expression returning truthy/falsy. Reference fields directly, e.g. `artifacts.find.issue_search.found != true` — do NOT wrap in {{ }} (that is template syntax and fails at run time).",
      ),
    z.object({
      and: z.array(ConditionSchema).min(1).max(LIST_MAX),
    }),
    z.object({
      or: z.array(ConditionSchema).min(1).max(LIST_MAX),
    }),
    z.object({
      not: ConditionSchema,
    }),
    NumericStateConditionSchema,
    TimeConditionSchema,
    StateConditionSchema,
    OutcomeConditionSchema,
  ]),
);

export type Condition = z.infer<typeof ConditionSchema>;

// ─── Action primitives (recursive discriminated union) ────────────────────

/**
 * Base fields every action carries. `id` is referenced by downstream
 * artifact lookups (`artifacts.<id>.<name>.<field>`) and by run-step audit
 * logs. Every action that PRODUCES an artifact MUST have an `id` (enforced
 * semantically in validate-definition, since the schema can't know which
 * actions produce). `id` must be a valid identifier so it can be used as a
 * plain template segment.
 */
const ActionBase = {
  id: z
    .string()
    .min(1)
    .max(64)
    .regex(
      /^[a-zA-Z_][a-zA-Z0-9_]*$/,
      "Action id must be a valid identifier (letters, digits, underscore; no leading digit)",
    )
    .optional(),
  description: z.string().max(TEXT_MAX).optional(),
  enabled: z.boolean().default(true),
  continue_on_error: z.boolean().default(false),
};

/**
 * The registered actions, whose config an automation carries opaquely.
 * automation-backend serves their schemas.
 */
export const automationActionConfigRegistry = defineConfigRegistry({
  plugin: pluginMetadata,
  id: "actions",
  label: "Automation action",
});

/**
 * The config of a provider action. The automation's own validation checks it,
 * because any field may hold a template.
 */
export const actionConfigSchema = () =>
  registryConfig({
    registry: automationActionConfigRegistry,
    typeKey: "action",
    validatedByOwner: true,
  });

/**
 * 1. Provider action — calls a registered action by namespaced id.
 */
export const ProviderActionSchema = z.object({
  ...ActionBase,
  action: z
    .string()
    .min(1)
    .max(REF_MAX)
    .regex(
      /^[a-z][a-z0-9_-]*\.[a-z][a-z0-9_-]*$/i,
      "Action id must be namespaced (plugin.action_name)",
    ),
  config: actionConfigSchema().default({}),
});

export type ProviderAction = z.infer<typeof ProviderActionSchema>;

// Forward declaration for self-referential Action schemas via z.lazy.
// Exported so downstream packages (and the oRPC contract) can name them.
export type ActionInput =
  | z.infer<typeof ProviderActionSchema>
  | ChooseInput
  | ParallelInput
  | DelayInput
  | RepeatInput
  | VariablesInput
  | ConditionGuardInput
  | StopInput
  | WaitForTriggerInput
  | WaitUntilInput
  | SequenceInput
  | SetSubjectInput
  | FindArtifactInput
  | CloseArtifactInput;

export interface ChooseInput {
  id?: string;
  description?: string;
  enabled?: boolean;
  continue_on_error?: boolean;
  choose: Array<{ when: ConditionInput; sequence: ActionInput[] }>;
  else?: ActionInput[];
}

export interface ParallelInput {
  id?: string;
  description?: string;
  enabled?: boolean;
  continue_on_error?: boolean;
  parallel: ActionInput[];
}

export interface DelayInput {
  id?: string;
  description?: string;
  enabled?: boolean;
  continue_on_error?: boolean;
  delay: { seconds: number } | { template: string };
}

export type RepeatMode =
  | { count: number }
  | { for_each: string }
  | { while: string; max_iterations?: number }
  | { until: string; max_iterations?: number };

export interface RepeatInput {
  id?: string;
  description?: string;
  enabled?: boolean;
  continue_on_error?: boolean;
  repeat: RepeatMode & { sequence: ActionInput[] };
}

export interface VariablesInput {
  id?: string;
  description?: string;
  enabled?: boolean;
  continue_on_error?: boolean;
  variables: Record<string, unknown>;
}

export interface ConditionGuardInput {
  id?: string;
  description?: string;
  enabled?: boolean;
  continue_on_error?: boolean;
  condition: ConditionInput;
}

export interface StopInput {
  id?: string;
  description?: string;
  enabled?: boolean;
  continue_on_error?: boolean;
  stop: { reason?: string; error?: boolean };
}

export interface SetSubjectInput {
  id?: string;
  description?: string;
  enabled?: boolean;
  continue_on_error?: boolean;
  set_subject: SetSubjectConfig;
}

export interface FindArtifactInput {
  id?: string;
  description?: string;
  enabled?: boolean;
  continue_on_error?: boolean;
  find_artifact: FindArtifactConfig;
}

export interface CloseArtifactInput {
  id?: string;
  description?: string;
  enabled?: boolean;
  continue_on_error?: boolean;
  close_artifact: CloseArtifactConfig;
}

export interface WaitForTriggerInput {
  id?: string;
  description?: string;
  enabled?: boolean;
  continue_on_error?: boolean;
  wait_for_trigger: {
    event: string;
    filter?: string;
    timeout_seconds?: number;
    context_key?: string;
  };
}

export interface WaitUntilInput {
  id?: string;
  description?: string;
  enabled?: boolean;
  continue_on_error?: boolean;
  wait_until: {
    condition: ConditionInput;
    timeout_seconds?: number;
    /** Default true (HA semantics): on timeout, continue rather than fail. */
    continue_on_timeout?: boolean;
  };
}

export interface SequenceInput {
  id?: string;
  description?: string;
  enabled?: boolean;
  continue_on_error?: boolean;
  sequence: ActionInput[];
}

/**
 * 2. Choose — if/elif/else branching.
 */
export const ChooseActionSchema: z.ZodType<ChooseInput> = z.lazy(() =>
  z.object({
    ...ActionBase,
    choose: z
      .array(
        z.object({
          when: ConditionSchema,
          sequence: z.array(ActionSchema).min(1).max(LIST_MAX),
        }),
      )
      .min(1)
      .max(LIST_MAX),
    else: z.array(ActionSchema).max(LIST_MAX).optional(),
  }),
);

/**
 * 3. Parallel — fan out actions concurrently; wait for all.
 */
export const ParallelActionSchema: z.ZodType<ParallelInput> = z.lazy(() =>
  z.object({
    ...ActionBase,
    parallel: z.array(ActionSchema).min(1).max(LIST_MAX),
  }),
);

/**
 * 4. Delay — sleep for a fixed or templated number of seconds.
 *
 * Either a plain number of seconds OR a template that renders to one.
 */
export const DelayActionSchema = z.object({
  ...ActionBase,
  delay: z.union([
    z.object({ seconds: z.number().int().min(0).max(86_400) }),
    z.object({ template: z.string().min(1).max(EXPRESSION_MAX) }),
  ]),
});

/**
 * 5. Repeat — count / for_each / while / until modes.
 *
 * - `count` runs the sequence N times. `repeat.index` is exposed.
 * - `for_each` is a template that renders to a JSON array; the sequence
 *   runs once per item, with `repeat.item` and `repeat.index` exposed.
 * - `while` evaluates a condition before each iteration; loop stops when
 *   it goes false. `max_iterations` defaults to 1000 as a safety net.
 * - `until` evaluates after each iteration; loop stops when it goes true.
 */
export const RepeatActionSchema: z.ZodType<RepeatInput> = z.lazy(() =>
  z.object({
    ...ActionBase,
    repeat: z.union([
      z.object({
        count: z.number().int().min(1).max(10_000),
        sequence: z.array(ActionSchema).min(1).max(LIST_MAX),
      }),
      z.object({
        for_each: z.string().min(1).max(EXPRESSION_MAX),
        sequence: z.array(ActionSchema).min(1).max(LIST_MAX),
      }),
      z.object({
        while: z.string().min(1).max(EXPRESSION_MAX),
        max_iterations: z.number().int().min(1).max(10_000).optional(),
        sequence: z.array(ActionSchema).min(1).max(LIST_MAX),
      }),
      z.object({
        until: z.string().min(1).max(EXPRESSION_MAX),
        max_iterations: z.number().int().min(1).max(10_000).optional(),
        sequence: z.array(ActionSchema).min(1).max(LIST_MAX),
      }),
    ]),
  }),
);

/**
 * 6. Variables — define local scoped values for downstream actions.
 *
 * Values can be literals or templates. Templates render at execution time
 * and the rendered value is stored under the variable name in scope.
 */
export const VariablesActionSchema = z.object({
  ...ActionBase,
  variables: z.record(z.string().min(1), z.unknown()).refine(
    (record) => Object.keys(record).length > 0,
    { message: "Add at least one variable." },
  ),
});

/**
 * 7. Condition (guard) — mid-run assertion. If false, the run halts
 * (unless `continue_on_error: true`).
 */
export const ConditionGuardActionSchema: z.ZodType<ConditionGuardInput> = z.lazy(
  () =>
    z.object({
      ...ActionBase,
      condition: ConditionSchema,
    }),
);

/**
 * 8. Stop — explicit halt with optional reason and error flag.
 */
export const StopActionSchema = z.object({
  ...ActionBase,
  stop: z.object({
    reason: z.string().max(TEXT_MAX).optional(),
    error: z.boolean().default(false),
  }),
});

/**
 * 12. Set subject - change which systems the run is about ("This run's
 * system"). Either `from`: a template naming an artifact
 * (`{{ artifacts.<actionId>.<name> }}`), whose `catalog.system` entity refs
 * (read through the artifact type's schema) become the subject; or
 * `systems`: a list of system ids or templates. `mode: add` widens the
 * current subject instead of replacing it. A typical use: a run started by
 * a Jira issue becomes about the systems of the incident it mirrors. The
 * change is recorded in the run's trace (the step's result) and stored with
 * the run.
 */
export const SetSubjectConfigSchema = z
  .object({
    from: z
      .string()
      .min(1)
      .max(EXPRESSION_MAX)
      .optional()
      .describe(
        "Template naming an artifact, e.g. {{ artifacts.open_incident.incident }}. The systems its schema marks as system references become the subject.",
      ),
    systems: z
      .array(z.string().min(1).max(EXPRESSION_MAX))
      .max(LIST_MAX)
      .optional()
      .describe(
        "System ids, or templates rendering to a system id or a list of ids, e.g. {{ trigger.payload.systemIds }}.",
      ),
    mode: z
      .enum(["replace", "add"])
      .default("replace")
      .describe("replace (default) sets the subject; add widens the current subject."),
  })
  .refine((config) => (config.from === undefined) !== (config.systems === undefined), {
    message: "set_subject needs exactly one of from (the result of a step) or systems (a list of system ids)",
  });

export type SetSubjectConfig = z.input<typeof SetSubjectConfigSchema>;

export const SetSubjectActionSchema = z.object({
  ...ActionBase,
  set_subject: SetSubjectConfigSchema,
});

/** Where `find_artifact` searches: this automation, every readable one, or one by id. */
export const FIND_ARTIFACT_FROM_THIS = "this_automation";
export const FIND_ARTIFACT_FROM_ANY = "any_automation";
/** `find_artifact.key: subject` - the artifact is about this run's system. */
export const FIND_ARTIFACT_KEY_SUBJECT = "subject";

export const ArtifactStateFilterSchema = z
  .enum(["open", "closed", "any"])
  .describe("open (default): not closed yet; closed: closed only; any: both.");

export type ArtifactStateFilter = z.infer<typeof ArtifactStateFilterSchema>;

/**
 * 13. Find artifact - look up an artifact an EARLIER run (of this automation
 * or another one) produced, and bind the newest match to
 * `artifacts.<id>.<localName>` (the same place a producing step writes), so
 * later steps read it exactly like an in-run artifact. Binds nothing (the
 * reference is empty) when nothing matches, so a `choose` on
 * `{{ artifacts.<id>.<localName> }}` can branch on "found".
 *
 * `key` narrows to artifacts about one thing: `subject` (any of this run's
 * systems) or a template rendering to a key. Reading another automation's
 * artifacts requires the run-as account to have read access on it.
 */
export const FindArtifactConfigSchema = z.object({
  type: z
    .string()
    .min(1)
    .max(REF_MAX)
    .describe(
      "Qualified artifact type, e.g. integration-jira.issue or incident.incident. List them with listArtifactTypes.",
    ),
  from: z
    .string()
    .min(1)
    .max(REF_MAX)
    .default(FIND_ARTIFACT_FROM_THIS)
    .describe(
      "this_automation (default), any_automation (every automation the run-as account can read), or the id of one automation.",
    ),
  key: z
    .string()
    .max(EXPRESSION_MAX)
    .optional()
    .describe(
      "subject: an artifact about this run's system; or a template rendering to the artifact key, e.g. {{ trigger.payload.issueKey }}. Omit to match any key.",
    ),
  state: ArtifactStateFilterSchema.default("open"),
  latest: z
    .literal(true)
    .default(true)
    .describe("Bind the newest match. Always true."),
});

export type FindArtifactConfig = z.input<typeof FindArtifactConfigSchema>;

export const FindArtifactActionSchema = z.object({
  ...ActionBase,
  find_artifact: FindArtifactConfigSchema,
});

/**
 * 14. Close artifact - mark an artifact of THIS automation closed, e.g. the
 * Jira issue artifact once the issue was resolved by a step. `artifact` names
 * it like set_subject.from: `{{ artifacts.<step id>.<name> }}` (a producing
 * step, a `find_artifact` step, or an earlier run's seeded artifact). Closing
 * an artifact that is already closed, or that is not set in this run, is a
 * no-op recorded in the step result.
 */
export const CloseArtifactConfigSchema = z.object({
  artifact: z
    .string()
    .min(1)
    .max(EXPRESSION_MAX)
    .describe(
      "Template naming the artifact to close, e.g. {{ artifacts.open_issue.issue }}.",
    ),
});

export type CloseArtifactConfig = z.input<typeof CloseArtifactConfigSchema>;

export const CloseArtifactActionSchema = z.object({
  ...ActionBase,
  close_artifact: CloseArtifactConfigSchema,
});

/**
 * What a `find_artifact` step records as its result (the run trace): what it
 * searched for and what it bound. Read back by the run explanation.
 */
export const FindArtifactStepResultSchema = z.object({
  search: z.object({
    type: z.string(),
    /** Human description of the searched automations. */
    source: z.string(),
    /** The keys matched; null = any key. */
    keys: z.array(z.string()).nullable(),
    /** Human description of the key (e.g. "this run's system sys-1"). */
    keyDescription: z.string(),
    state: ArtifactStateFilterSchema,
  }),
  match: z
    .object({
      artifactId: z.string(),
      automationId: z.string(),
      runId: z.string(),
      key: z.string().nullable(),
      createdAt: z.string(),
      closed: z.boolean(),
    })
    .nullable(),
  /** Where the match is readable, e.g. artifacts.open_issue.issue. */
  boundTo: z.string(),
});

export type FindArtifactStepResult = z.infer<typeof FindArtifactStepResultSchema>;

/** What a `close_artifact` step records as its result. */
export const CloseArtifactStepResultSchema = z.object({
  artifactId: z.string().nullable(),
  closed: z.boolean(),
  /** Why nothing was closed, when `closed` is false. */
  reason: z.string().optional(),
});

export type CloseArtifactStepResult = z.infer<typeof CloseArtifactStepResultSchema>;

/**
 * 10. Sequence — wrap an ordered list of actions as a single action.
 *
 * Mirrors HA's `sequence:` wrapping. Primary use case: providing a
 * multi-action branch inside `parallel` (each parallel branch is itself
 * an Action, so without this wrapper you'd be limited to one action per
 * branch). Also useful when an `id` / `continue_on_error` should apply
 * to a group of actions atomically.
 *
 * Implementation: identical to walking a top-level `actions:` list.
 */
export const SequenceActionSchema: z.ZodType<SequenceInput> = z.lazy(() =>
  z.object({
    ...ActionBase,
    sequence: z.array(ActionSchema).min(1).max(LIST_MAX),
  }),
);

/**
 * 9. Wait for trigger — suspend the run until a matching event arrives.
 *
 * `context_key` defaults to the trigger event's declared context key
 * (typically `incidentId`), so a wait inside an incident.created run
 * matches the incident.resolved event for the same incident.
 */
export const WaitForTriggerActionSchema = z.object({
  ...ActionBase,
  wait_for_trigger: z.object({
    event: z.string().min(1).max(REF_MAX),
    filter: z
      .string()
      .max(EXPRESSION_MAX)
      .optional()
      .describe(
        "Optional bare expression (no {{ }}) returning truthy/falsy. Gates which incoming events resume the run.",
      ),
    timeout_seconds: z
      .number()
      .int()
      .min(1)
      .max(60 * 60 * 24 * 30) // 30 days
      .optional(),
    context_key: z.string().max(REF_MAX).optional(),
  }),
});

/**
 * 11. Wait until — suspend the run until a CONDITION becomes true, with an
 * optional timeout. Unlike `wait_for_trigger` (wait for an *event*), this
 * is woken by changes of the entities the condition reads.
 *
 * `continue_on_timeout` defaults to true (HA's `wait_template` semantics):
 * on timeout the run continues rather than failing.
 */
export const WaitUntilActionSchema: z.ZodType<WaitUntilInput> = z.lazy(() =>
  z.object({
    ...ActionBase,
    wait_until: z.object({
      condition: ConditionSchema,
      timeout_seconds: z
        .number()
        .int()
        .min(1)
        .max(60 * 60 * 24 * 30) // 30 days
        .optional(),
      continue_on_timeout: z.boolean().default(true),
    }),
  }),
);

/**
 * The discriminated union of all action primitives. Discrimination is by
 * presence of a key (action / choose / parallel / etc.), matching the
 * YAML-friendly authoring style.
 *
 * Implemented as `z.union` (zod's `discriminatedUnion` requires a single
 * tag field, which we don't use). The dispatch engine narrows manually.
 */
export const ActionSchema: z.ZodType<ActionInput> = z.lazy(() =>
  z.union([
    ProviderActionSchema,
    ChooseActionSchema,
    ParallelActionSchema,
    DelayActionSchema,
    RepeatActionSchema,
    VariablesActionSchema,
    ConditionGuardActionSchema,
    StopActionSchema,
    WaitForTriggerActionSchema,
    WaitUntilActionSchema,
    SequenceActionSchema,
    SetSubjectActionSchema,
    FindArtifactActionSchema,
    CloseArtifactActionSchema,
  ]),
);

export type Action = z.infer<typeof ActionSchema>;

// ─── Execution mode ───────────────────────────────────────────────────────

/**
 * What to do when a trigger fires while a previous run of the same
 * automation is still in progress.
 *
 *   - `single`: skip the new trigger (default; safest for stateful flows).
 *   - `parallel`: start a new run alongside; runs are independent.
 *   - `queued`: one run at a time. A new trigger waits (a `pending` run) and
 *     starts when the run before it ends, in the order of arrival.
 *   - `restart`: abort the in-flight run, start fresh.
 */
export const AutomationModeSchema = z
  .enum(["single", "parallel", "queued", "restart"])
  .default("single")
  .describe(
    "What to do when a trigger fires during a run: single skips the new event, parallel runs both (up to max_runs), queued lets the new one wait and runs them one after the other in order of arrival, restart cancels the current run.",
  );

export type AutomationMode = z.infer<typeof AutomationModeSchema>;

/**
 * Scope the concurrency `mode` is evaluated over.
 *
 *   - `automation` (default): one concurrency bucket for the whole
 *     automation. `single` allows one in-flight run total; `restart`
 *     cancels every active run.
 *   - `context_key`: an independent bucket per `contextKey` (typically
 *     per system / incident). `single` allows one in-flight run *per
 *     context key* (system A and system B run concurrently, but a second
 *     run for system A is deduped); `restart` cancels only the active
 *     runs sharing the incoming context key.
 *
 * Backward-compatible: omitted defaults to `automation`, so existing
 * automations behave exactly as before.
 */
export const ConcurrencyScopeSchema = z
  .enum(["automation", "context_key"])
  .default("automation")
  .describe(
    "Whether the concurrency mode counts the whole automation (automation) or each system or incident separately (context_key).",
  );

export type ConcurrencyScope = z.infer<typeof ConcurrencyScopeSchema>;

// ─── Automation definition (top-level) ────────────────────────────────────

const AutomationDefinitionObjectSchema = z.object({
  /** Operator-visible name. */
  name: z.string().min(1).max(200),
  /** Optional description for the UI / docs. */
  description: z.string().max(TEXT_MAX).optional(),
  /** Entry points. At least one required. */
  triggers: z.array(TriggerSchema).min(1).max(50),
  /** Pre-run gate conditions. All must pass for the actions to run. */
  conditions: z.array(ConditionSchema).max(LIST_MAX).default([]),
  /** Ordered list of actions. */
  actions: z.array(ActionSchema).max(LIST_MAX).default([]),
  /** Concurrency mode. */
  mode: AutomationModeSchema,
  /** Scope the concurrency mode is evaluated over (per-automation vs per-context-key). */
  concurrency_scope: ConcurrencyScopeSchema,
  /** Max parallel runs (only meaningful in `parallel` mode). */
  max_runs: z
    .number()
    .int()
    .min(1)
    .max(1000)
    .default(10)
    .describe(
      "Most runs allowed at once. Only used by the parallel mode; queued always runs one at a time.",
    ),
  /**
   * Explicit live-state resolution list (sensing layer). By default the
   * engine resolves the state of the system named by the trigger's
   * `contextKey` (the common single-system case). Listing system ids here
   * resolves their state too, surfaced in templates under
   * `health.systems[<id>]` for cross-system rules. Bounded to keep the
   * pre-evaluation batch query cheap.
   */
  uses_state: z
    .array(z.string().min(1).max(REF_MAX))
    .max(50)
    .optional()
    .describe(
      "Extra system ids whose live health state is resolved into scope under health.systems[id].",
    ),
  /**
   * Trailing window (minutes) for the `health.*.transitions_in_window`
   * count folded into scope. Lets an operator author custom flapping
   * rules ("N status changes in M minutes") via a numeric_state condition
   * over that field. Defaults to 60 when omitted.
   */
  state_window_minutes: z
    .number()
    .int()
    .min(1)
    .max(60 * 24 * 7) // up to a week
    .optional()
    .describe(
      "Window (minutes) for health.*.transitions_in_window. Default 60.",
    ),
});

/**
 * Expression fields (`when`, `conditions`, a `condition` guard,
 * `wait_until.condition`, a trigger / `wait_for_trigger` `filter`,
 * `window.partitionBy`, `repeat.for_each|while|until`, `numeric_state.value`)
 * are parsed as BARE expressions: they must not contain `{{ }}` template
 * delimiters. Catching it here blocks the save (create / update / GitOps /
 * editor) instead of letting it throw a parse error at dispatch time.
 */
function refineExpressions(
  definition: z.infer<typeof AutomationDefinitionObjectSchema>,
  ctx: z.RefinementCtx,
): void {
  for (const issue of collectExpressionDelimiterIssues(definition)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: issue.path,
      message: issue.message,
    });
  }
}

/**
 * The full definition of an automation. Persisted as JSON in
 * `automations.definition`. Round-trippable to YAML.
 */
export const AutomationDefinitionSchema =
  AutomationDefinitionObjectSchema.superRefine(refineExpressions);

/**
 * The definition as it is read. The size limits are for what is saved now: an
 * automation from before a limit existed still has to load, run and open in the
 * editor.
 */
export const StoredAutomationDefinitionSchema = withoutSizeLimits(
  AutomationDefinitionSchema,
);

/**
 * The definition as a GitOps file carries it. The name comes from the file's
 * metadata, like for every other kind, so `name` may be left out.
 */
export const AutomationManifestSchema = AutomationDefinitionObjectSchema.extend({
  name: AutomationDefinitionObjectSchema.shape.name
    .default("")
    .describe("Leave it out: the automation is named by metadata.title (or metadata.name)."),
}).superRefine(refineExpressions);

export type AutomationDefinition = z.infer<typeof AutomationDefinitionSchema>;

// ─── Automation persistence row schemas (API surface) ─────────────────────

export const AutomationStatusSchema = z.enum(["enabled", "disabled"]);
export type AutomationStatus = z.infer<typeof AutomationStatusSchema>;

/**
 * Optional grouping label, stored as its own row column (not part of the
 * definition / YAML). A single free-text "category" (HA-style) used purely
 * to organize the list into collapsible sections. Empty / absent means the
 * automation lives in the implicit "Ungrouped" bucket.
 */
export const AutomationGroupSchema = z.string().trim().min(1).max(120);

export const AutomationSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  group: AutomationGroupSchema.optional(),
  status: AutomationStatusSchema,
  definition: StoredAutomationDefinitionSchema,
  /**
   * Id of the application (service account) this automation runs as. EVERY
   * data-access call an action makes authenticates as this bounded identity -
   * the automation can never exceed what the service account is allowed.
   * Nullable only for legacy rows created before this field existed; such an
   * automation fails to run until a service account is assigned.
   */
  runAs: z.string().nullable(),
  managedBy: z.string().optional().describe("GitOps provider id when managed declaratively"),
  /**
   * Present when the stored definition refers to something that can never
   * resolve (for example a field a trigger does not have), so the automation
   * cannot run as written. One plain sentence per problem; absent when the
   * automation is fine or the server could not tell.
   */
  needsAttention: z
    .object({ reasons: z.array(z.string()) })
    .optional()
    .describe("Why the stored automation cannot run as written, when it cannot."),
  /**
   * Events that started no run because the automation was busy (mode `single`,
   * the limit of `parallel`, a full queue). Absent while nothing was skipped.
   */
  skippedEvents: z
    .object({ count: z.number().int(), lastAt: z.coerce.date() })
    .optional()
    .describe(
      "Events that started no run because a run was active (mode `single`, the limit of `parallel`, or a full queue of `queued`): how many and when the last one arrived. Counted since the mode, the limit or what counts as already running was last changed. Absent when none was skipped.",
    ),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export type Automation = z.infer<typeof AutomationSchema>;

/** What a create or update answers: the automation, and what to look at. */
export const SavedAutomationSchema = AutomationSchema.extend({
  /** Problems this write introduced that did not block it, for example a payload field no trigger declares. */
  warnings: z.array(z.lazy(() => DefinitionIssueSchema)).optional(),
});
export type SavedAutomation = z.infer<typeof SavedAutomationSchema>;

// ─── Run state ────────────────────────────────────────────────────────────

export const RunStatusSchema = z.enum([
  "pending",
  "running",
  "waiting",
  "success",
  "failed",
  "cancelled",
  "skipped",
]);

export type RunStatus = z.infer<typeof RunStatusSchema>;

/**
 * How a run ended as a person reads it: the stored statuses, and a run that
 * went to the end although a step failed (`runResult`).
 */
export const RunResultSchema = z.enum([...RunStatusSchema.options, "finished_with_errors"]);
export type RunResult = z.infer<typeof RunResultSchema>;

export const StepStatusSchema = z.enum([
  "pending",
  "running",
  "success",
  "failed",
  "skipped",
  "waiting",
]);

export type StepStatus = z.infer<typeof StepStatusSchema>;

/** What a run says about steps that failed, wherever a run is listed. */
const RunProblemFields = {
  failedSteps: z
    .number()
    .int()
    .min(0)
    .describe(
      "How many steps failed. A run goes on after a failed step that is set to continue on error and still has the status `success`, so read both before calling a run successful.",
    ),
  problem: z
    .string()
    .optional()
    .describe("In one sentence what went wrong, when the run or one of its steps failed."),
};

export const AutomationRunSchema = z.object({
  id: z.string(),
  automationId: z.string(),
  triggerId: z.string().describe("Which trigger fired this run"),
  triggerEventId: z.string(),
  triggerPayload: z.record(z.string(), z.unknown()),
  contextKey: z
    .string()
    .nullable()
    .describe("Durable key linking this run to a domain entity (e.g. incidentId)"),
  subject: RunSubjectSchema.nullable()
    .optional()
    .describe(
      "The systems this run is about (\"This run's system\"), resolved when the run started. Null for runs from before subjects existed.",
    ),
  status: RunStatusSchema.describe(
    "`pending`: the run waits for the run before it (mode `queued`); cancel it to drop the event.",
  ),
  errorMessage: z.string().optional(),
  ...RunProblemFields,
  startedAt: z.coerce
    .date()
    .describe("When the run started; for a waiting run, when its event arrived."),
  finishedAt: z.coerce.date().optional(),
  queuedAt: z.coerce
    .date()
    .optional()
    .describe("When the run began to wait for the run before it, if it did."),
});

export type AutomationRun = z.infer<typeof AutomationRunSchema>;

/**
 * An automation as listed on the overview page: the automation plus a glance
 * at its most recent run, so a failing automation stands out without opening
 * its run history.
 */
export const AutomationListItemSchema = AutomationSchema.extend({
  lastRun: z
    .object({
      status: RunStatusSchema,
      startedAt: z.coerce.date(),
      errorMessage: z.string().optional(),
      ...RunProblemFields,
    })
    .optional()
    .describe("The most recent run, if the automation has run at all"),
});

export type AutomationListItem = z.infer<typeof AutomationListItemSchema>;

export const AutomationRunStepSchema = z.object({
  id: z.string(),
  runId: z.string(),
  /** Hierarchical path of the action in the action tree, e.g. "actions[0].choose[1].then[2]". */
  actionPath: z.string(),
  /** Action id when the user assigned one, else null. */
  actionId: z.string().nullable(),
  /** Action kind discriminator: "action" | "choose" | "parallel" | ... */
  actionKind: z.string(),
  /** For provider actions, the resolved action id (e.g. "jira.create_issue"). */
  providerActionId: z.string().nullable(),
  status: StepStatusSchema,
  attempts: z.number().int(),
  errorMessage: z.string().optional(),
  resultPayload: z
    .record(z.string(), z.unknown())
    .optional()
    .describe("Result data returned by the action — typically the artifact."),
  startedAt: z.coerce.date(),
  finishedAt: z.coerce.date().optional(),
});

export type AutomationRunStep = z.infer<typeof AutomationRunStepSchema>;

// ─── Artifact ─────────────────────────────────────────────────────────────

/**
 * A persisted artifact — what an action produced in an external system,
 * recorded so future actions in the same automation (or future runs) can
 * find and act on it.
 *
 * Keyed by `(automationId, contextKey, artifactType)` for the common case
 * and additionally indexed by `actionId` when the operator assigned one.
 */
export const AutomationArtifactSchema = z.object({
  id: z.string(),
  automationId: z.string(),
  runId: z.string(),
  /** Step that produced this artifact. */
  stepId: z.string(),
  /** Optional operator-assigned action id (preferred lookup key). */
  actionId: z.string().nullable(),
  /** Provider-declared artifact type id (e.g. `jira.issue`, `teams.message`). */
  artifactType: z.string(),
  /** Free-form payload — the artifact data. */
  data: z.record(z.string(), z.unknown()),
  /** Durable lookup key (typically `incidentId`). */
  contextKey: z.string().nullable(),
  /**
   * Stable identity of the artifact: what it is about. Defaults to the run's
   * system when the run is about exactly one, else the run's context key;
   * an action may set it explicitly. `find_artifact` and `listArtifacts`
   * filter by it. Null when the run had neither.
   */
  key: z.string().nullable(),
  /**
   * When the artifact was closed: by its type's lifecycle (e.g. the incident
   * resolved) or by a `close_artifact` step. Absent while open.
   */
  closedAt: z.coerce.date().optional(),
  createdAt: z.coerce.date(),
});

export type AutomationArtifact = z.infer<typeof AutomationArtifactSchema>;

// ─── API inputs ──────────────────────────────────────────────────────────

export const CreateAutomationInputSchema = z.object({
  name: z.string().min(1).max(200).describe("Name of the automation."),
  description: z
    .string()
    .max(5000)
    .optional()
    .describe("What the automation does and why."),
  group: AutomationGroupSchema.optional().describe(
    "Group name used to organize automations. Omit for Ungrouped.",
  ),
  status: AutomationStatusSchema.default("enabled").describe(
    "Whether the automation fires on its triggers.",
  ),
  definition: AutomationDefinitionSchema.describe(
    "Triggers, conditions and actions of the automation.",
  ),
  /**
   * Required: the application (service account) the automation runs as. The
   * caller must be authorized to bind it (its access rules must be a subset of
   * the caller's). See `isApplicationBindable`.
   */
  runAs: z
    .string()
    .min(1, requiredMessage({ field: "service account", verb: "choose" }))
    .max(200)
    .describe("Id of the application (service account) the automation runs as."),
  /**
   * Optional owning-team id. When present, `autoAuthMiddleware` resolves the
   * team and writes the owning-team grant for the created automation (via
   * `instanceAccess.create`). The field is intentionally NOT written to the
   * automation row — it is consumed exclusively by the middleware. The handler
   * destructures it out before passing the remainder to the store.
   */
  teamId: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe("Id of the team that owns the automation."),
});

export type CreateAutomationInput = z.infer<typeof CreateAutomationInputSchema>;

export const UpdateAutomationInputSchema = z.object({
  id: ResourceIdSchema.describe("Id of the automation to update."),
  name: z.string().min(1).max(200).optional().describe("New name."),
  description: z
    .string()
    .max(5000)
    .nullish()
    .describe("New description; null clears it."),
  /**
   * `null` clears the group (back to Ungrouped); `undefined` leaves it
   * unchanged; a string sets it. Modeled with `.nullish()` so the set-builder
   * can distinguish "clear" from "no change".
   */
  group: AutomationGroupSchema.nullish().describe(
    "New group name; null moves the automation to Ungrouped.",
  ),
  status: AutomationStatusSchema.optional().describe("Enable or disable it."),
  definition: wholeValue(AutomationDefinitionSchema).optional().describe(
    "Replacement definition (the complete definition, not a patch).",
  ),
  /**
   * Change the bound service account. `undefined` leaves it unchanged. When
   * provided, the caller must be authorized to bind it (subset check).
   */
  runAs: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe("Id of the application (service account) to run as from now on."),
});

export type UpdateAutomationInput = z.infer<typeof UpdateAutomationInputSchema>;

export const ValidateDefinitionInputSchema = z.object({
  definition: z
    .unknown()
    .describe("The drafted automation definition to validate."),
  baseline: z
    .unknown()
    .optional()
    .describe(
      "The saved definition this draft replaces. Problems it already has are reported as warnings, not errors.",
    ),
});

const DefinitionIssueSchema = z.object({
  path: z.array(z.union([z.string(), z.number()])),
  message: z.string(),
});

export const ValidateDefinitionResultSchema = z.object({
  valid: z.boolean(),
  errors: z.array(DefinitionIssueSchema),
  warnings: z
    .array(DefinitionIssueSchema)
    .optional()
    .describe(
      "Advice that does not block saving, e.g. a target that matches no systems or a first / all trigger over more instances than the runtime evaluates.",
    ),
});

/**
 * `listArtifacts` input: artifacts of every automation the caller can read,
 * newest first, keyset-paged (`cursor` = the previous page's `nextCursor`).
 */
export const ListArtifactsInputSchema = z.object({
  automationId: ResourceIdSchema.optional().describe(
    "Only artifacts of this automation.",
  ),
  key: z
    .string()
    .min(1)
    .max(REF_MAX)
    .optional()
    .describe(
      "Only artifacts with this key (what they are about, usually a system id).",
    ),
  type: z
    .string()
    .min(1)
    .max(REF_MAX)
    .optional()
    .describe("Only artifacts of this qualified type, e.g. incident.incident."),
  state: ArtifactStateFilterSchema.default("open"),
  limit: z
    .number()
    .int()
    .min(1)
    .max(200)
    .default(50)
    .describe("Maximum number of artifacts to return."),
  cursor: z
    .string()
    .max(500)
    .optional()
    .describe("nextCursor of the previous page."),
});

/** One `listArtifacts` row: the artifact plus its automation's name. */
export const ListedArtifactSchema = AutomationArtifactSchema.extend({
  automationName: z.string(),
});

export type ListedArtifact = z.infer<typeof ListedArtifactSchema>;

export const ListArtifactsResultSchema = z.object({
  items: z.array(ListedArtifactSchema),
  /** Pass as `cursor` to read the next page; null on the last page. */
  nextCursor: z.string().nullable(),
});

export type ListArtifactsResult = z.infer<typeof ListArtifactsResultSchema>;

export const ListRunsInputSchema = z.object({
  automationId: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe("Only runs of this automation."),
  status: RunResultSchema.optional().describe(
      "Only runs with this result. `success` leaves out the runs in which a step failed; those are `finished_with_errors`.",
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(200)
    .default(50)
    .describe("Maximum number of runs to return."),
  offset: z
    .number()
    .int()
    .min(0)
    .max(1_000_000)
    .default(0)
    .describe("Number of runs to skip."),
});

export const ListRunsForSystemInputSchema = z.object({
  systemId: ResourceIdSchema.describe("Id of the system."),
  /** Maximum number of runs across all automations. */
  limit: z.number().int().min(1).max(200).default(50),
  /** Only runs started strictly before this (paging backwards). */
  before: z.coerce.date().optional(),
  /** Only runs started at or after this. */
  since: z.coerce.date().optional(),
});

/** A run in a per-system listing: the run without its trigger payload. */
export const SystemAutomationRunSchema = AutomationRunSchema.omit({
  triggerPayload: true,
});
export type SystemAutomationRun = z.infer<typeof SystemAutomationRunSchema>;

/**
 * Runs for one system, grouped by automation (the list post-filter is keyed on
 * the automation id, so a team-scoped caller only sees automations they can
 * read). Every run is newest first; the `limit` applies across all groups.
 */
export const SystemAutomationRunsSchema = z.object({
  automations: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      enabled: z.boolean(),
      runs: z.array(SystemAutomationRunSchema),
    }),
  ),
});
export type SystemAutomationRuns = z.infer<typeof SystemAutomationRunsSchema>;

export const ManualRunInputSchema = z.object({
  automationId: z
    .string()
    .min(1)
    .max(200)
    .describe("Id of the automation to run."),
  triggerId: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe("Id of the trigger whose payload shape the run simulates."),
  payload: z
    .record(z.string(), z.unknown())
    .default({})
    .describe("Trigger payload handed to the run."),
});

// ─── Plugin-contributed trigger / action / artifact info (registry API) ──

/**
 * Wire format for "what triggers does this plugin offer" listing endpoints.
 */
/**
 * What makes a trigger an OUTCOME: its domain, the entity kind it watches,
 * whether it is a state or an event, the target dimensions it accepts and,
 * for state outcomes, the label of the matching condition.
 */
export const TriggerOutcomeInfoSchema = z.object({
  domain: z.string().describe("Domain the outcome is grouped under, e.g. health."),
  entityKind: z.string().describe("Entity kind the outcome is evaluated on."),
  noun: z
    .string()
    .optional()
    .describe('What one instance is called in the editor wording, e.g. "incident". Absent: "system".'),
  shape: z
    .enum(["state", "event"])
    .describe("state outcomes hold over time (and can be conditions); event outcomes only fire."),
  targetDimensions: z.array(TargetDimensionSchema),
  conditionLabel: z
    .string()
    .optional()
    .describe("Label of the matching outcome condition, for state outcomes."),
  supportsAggregate: z
    .boolean()
    .optional()
    .describe("A state outcome that lists its instances: behavior first / all are available."),
  supportsHeldSince: z
    .boolean()
    .optional()
    .describe("It knows since when it holds, so an outcome condition over it may take a for."),
});

export type TriggerOutcomeInfo = z.infer<typeof TriggerOutcomeInfoSchema>;

/**
 * One registered outcome, for catalogs (`listOutcomes`, the AI capability
 * list): a trigger, a condition, or both. Condition-only outcomes are listed
 * here although `listTriggers` does not have them.
 */
export const OutcomeInfoSchema = z.object({
  qualifiedId: z.string().describe("Outcome id, used as the trigger event and the condition id."),
  label: z.string().describe("Trigger label, e.g. System goes down."),
  description: z.string().optional(),
  keywords: z
    .array(z.string())
    .optional()
    .describe("Other words people use for it (search and AI only; never shown as the description)."),
  conditionLabel: z
    .string()
    .optional()
    .describe("Condition label, e.g. System is down. Absent: not usable as a condition."),
  domain: z.string().describe("Domain the outcome is grouped under, e.g. health."),
  entityKind: z.string(),
  shape: z.enum(["state", "event"]),
  ownerPluginId: z.string(),
  targetDimensions: z.array(TargetDimensionSchema),
  conditionOnly: z
    .boolean()
    .describe("A condition only: no trigger is compiled for it (listTriggers does not have it)."),
  condition: z.boolean().describe("Usable as an outcome condition."),
  behaviors: z
    .array(z.enum(["each", "first", "all"]))
    .describe("Trigger behaviors it supports (first / all need a state outcome that lists its instances)."),
  supportsAggregate: z
    .boolean()
    .describe("A state outcome that lists its instances: behavior first / all and outcome conditions work."),
  supportsHeldSince: z
    .boolean()
    .describe("It knows since when it holds, so an outcome condition over it may take a for."),
  paramsSchema: z
    .record(z.string(), z.unknown())
    .optional()
    .describe("JSON Schema of the parameters (the trigger config / condition config)."),
});

export type OutcomeInfo = z.infer<typeof OutcomeInfoSchema>;

/**
 * The group a trigger is listed under in the editor's trigger picker:
 * `outcomes` next to the purpose-specific outcomes, or `events` under the
 * advanced, generic events.
 */
export const TriggerPickerGroupSchema = z.enum(["outcomes", "events"]);
export type TriggerPickerGroup = z.infer<typeof TriggerPickerGroupSchema>;

export const TriggerInfoSchema = z.object({
  qualifiedId: z.string(),
  displayName: z.string(),
  description: z.string().optional(),
  category: z.string().default("Uncategorized"),
  ownerPluginId: z.string(),
  payloadSchema: z.record(z.string(), z.unknown()).describe("JSON Schema"),
  configSchema: z
    .record(z.string(), z.unknown())
    .optional()
    .describe("JSON Schema, when the trigger needs configuration"),
  contextKey: z
    .string()
    .optional()
    .describe("Default context key path inside the payload (e.g. 'incidentId')"),
  contextKeyLabel: z
    .string()
    .optional()
    .describe(
      "Human label for the trigger's built-in context dimension (e.g. 'system'). UI hint only - shown as the default partition in the window editor. Absent ⇒ no built-in context (per automation).",
    ),
  connectionProviderId: z
    .string()
    .optional()
    .describe(
      "Fully-qualified integration provider id whose connection store + option resolvers supply this trigger's config dropdowns",
    ),
  outcome: TriggerOutcomeInfoSchema.optional().describe(
    "Present when the trigger is an outcome (a purpose-specific trigger over a target of systems).",
  ),
  pickerGroup: TriggerPickerGroupSchema.optional().describe(
    "Where the editor's trigger picker lists a trigger that is not an outcome: outcomes (a moment users care about, e.g. Problem opened) or events (the advanced, generic list). Absent means events. Outcome triggers are always listed with the outcomes.",
  ),
  providesSubject: TriggerSubjectProvisionSchema.optional(),
  requiredAccessRules: z
    .array(z.string())
    .optional()
    .describe(
      "Access rules (qualified ids) the automation's runAs service account must hold to receive this event",
    ),
});

export type TriggerInfo = z.infer<typeof TriggerInfoSchema>;

export const ActionInfoSchema = z.object({
  qualifiedId: z.string(),
  displayName: z.string(),
  description: z.string().optional(),
  category: z.string().default("Uncategorized"),
  ownerPluginId: z.string(),
  configSchema: z.record(z.string(), z.unknown()),
  produces: z.string().optional().describe("Artifact type id this action produces, if any"),
  consumes: z
    .array(z.string())
    .default([])
    .describe("Artifact type ids this action consumes"),
  connectionProviderId: z
    .string()
    .optional()
    .describe(
      "Fully-qualified integration provider id whose connection store + option resolvers supply this action's config dropdowns",
    ),
  requiredAccessRules: z
    .array(z.string())
    .optional()
    .describe(
      "Access rules (qualified ids) the automation's runAs service account must hold for this action to execute",
    ),
  supportsDryRun: z
    .boolean()
    .optional()
    .describe(
      "The action can simulate itself without side effects. Test it with automation.testStep mode dryRun; other actions can only be previewed or run after an explicit confirmation.",
    ),
});

export type ActionInfo = z.infer<typeof ActionInfoSchema>;

export const ArtifactTypeInfoSchema = z.object({
  qualifiedId: z.string(),
  displayName: z.string(),
  description: z.string().optional(),
  ownerPluginId: z.string(),
  schema: z.record(z.string(), z.unknown()).describe("JSON Schema for the data field"),
  /**
   * How an artifact of this type closes on its own, when its type declares a
   * lifecycle (e.g. the incident artifact closes when the incident resolves).
   * Absent: it closes only through a close_artifact step.
   */
  closesWhen: z
    .object({
      entityKind: z.string(),
      description: z.string(),
    })
    .optional(),
});

export type ArtifactTypeInfo = z.infer<typeof ArtifactTypeInfoSchema>;

// ─── Reactive entity engine — two-stage queue payloads ─────────────────────
//
// The entity state machine (`defineEntity`, automation-backend) emits an
// internal `ENTITY_CHANGED` hook on every real diff. These schemas are the
// wire shapes for the two-stage dispatch pipeline (reactive automation
// engine §13.2). Defined here so later phases (Stage-1 routing, Stage-2
// dispatch) consume one canonical zod source of truth.

/**
 * Stage-1 input — the `ENTITY_CHANGED` hook payload. `prev` is null on
 * create; `next` is null on remove (a tombstone). `delta` carries only the
 * changed fields; `actor` is the mutating actor (from `HookEventMeta`).
 */
export const EntityChangedSchema = z.object({
  kind: z.string(),
  id: z.string(),
  prev: z.record(z.string(), z.unknown()).nullable(), // null on create
  next: z.record(z.string(), z.unknown()).nullable(), // null on remove (tombstone)
  delta: z.record(z.string(), z.unknown()), // changed fields only
  changedFields: z.array(z.string()),
  actor: ActorSchema, // from HookEventMeta
  occurredAt: z.string(), // ISO
  /**
   * Stable, per-change identity generated ONCE at emit time and carried
   * through every at-least-once redelivery of THIS change. Distinguishes two
   * DISTINCT changes to the same entity that share an `occurredAt`
   * (millisecond granularity) so the Stage-2 trigger jobId dedupes
   * redeliveries of one change without collapsing two real changes (reactive
   * automation engine §13.2). Optional for back-compat with payloads emitted
   * before this field existed; the router falls back to `occurredAt`.
   */
  changeId: z.string().optional(),
});

export type EntityChanged = z.infer<typeof EntityChangedSchema>;

/**
 * Stage-2 per-run dispatch job. Either a fresh run from a trigger match,
 * or a resume of a suspended `wait_until`.
 */
export const DispatchJobSchema = z.discriminatedUnion("reason", [
  z.object({
    // fresh run from a trigger match
    reason: z.literal("trigger"),
    automationId: z.string(),
    triggerId: z.string(),
    ref: z.string(), // `${kind}:${id}`
    changed: EntityChangedSchema,
  }),
  z.object({
    // resume a suspended wait_until
    reason: z.literal("wake"),
    runId: z.string(),
    waitLockId: z.string(),
    ref: z.string(),
    changed: EntityChangedSchema,
  }),
]);

export type DispatchJob = z.infer<typeof DispatchJobSchema>;
