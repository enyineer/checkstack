/**
 * Problems owned by automation-backend:
 *
 * - "Automation failing" (`automation.run-failing`): a failed run opens it,
 *   the next successful run closes it. Reported from the run store's one
 *   terminal-status choke point.
 * - "Automation problem" (`automation.problem`): opened and closed by the
 *   built-in "Open problem" / "Close problem" actions, which produce a typed
 *   `problem` artifact later steps (and other automations) can use.
 */
import { z } from "zod";
import type { ProblemKindHandle, ProblemNotifyContext } from "@checkstack/problems-backend-api";
import {
  ProblemSeveritySchema,
  ProblemStateSchema,
  severityImportance,
  type ProblemEvidenceOf,
  type ProblemKeyOf,
  type FactValue,
  type ProblemStoryInput,
  problemMessageStage,
} from "@checkstack/problems-common";
import {
  automationProblemMessages,
  automationRunStoryLink,
  automationStoryLink,
  AUTOMATION_PROBLEM_KEY_MAX,
  automationProblem,
  automationProblemCollapseKey,
  automationProblemsAlertType,
  automationTarget,
  createAutomationSubject,
  deriveAutomationProblemKey,
  type automationRunFailingProblem,
  RUN_SUBJECT_KINDS,
  entityRef,
} from "@checkstack/automation-common";
import {
  countLabel,
  resolveRoute,
  toStoredText,
  type StoredText,
  configString,
  Versioned,
  withConfigMeta,
} from "@checkstack/common";
import { systemRule } from "./dispatch/run-as";
import { suggestFix } from "./explain/fix-hints";
import type { RunFailureContext } from "./run-failure-context";
import { automationRoutes } from "@checkstack/automation-common";
import { defineAction, defineArtifactType } from "@checkstack/automation-backend-api";
import { dryRunPlan, dryRunProblems, refusedBy, runAsProblems, type RunAsAccess } from "@checkstack/automation-backend-api";

type RunFailingKey = ProblemKeyOf<typeof automationRunFailingProblem>;
type RunFailingEvidence = ProblemEvidenceOf<typeof automationRunFailingProblem>;
type ProblemKey = ProblemKeyOf<typeof automationProblem>;
type ProblemEvidence = ProblemEvidenceOf<typeof automationProblem>;

/** Max chars of a run error kept in the evidence. */
const MAX_ERROR_CHARS = 500;
/** Max facts one step may attach. */
const MAX_FACTS = 50;

function truncate(text: string | null | undefined, max: number): string | null {
  if (text === null || text === undefined || text.length === 0) return null;
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

// ─── Automation failing ───────────────────────────────────────────────────

/** What the reporter needs about a finished run. */
export interface FinishedRun {
  runId: string;
  automationId: string;
  status: "success" | "failed" | "cancelled" | "skipped";
  errorMessage: string | null;
  triggerEventId: string | null;
}

/** Stable ids of the "Automation failing" story. */
export const RUN_FAILING_STORY_GROUP_ID = "failed-step";
/** Item id when the failing step is not known (a run that failed outside a step). */
export const RUN_FAILING_STORY_RUN_ITEM_ID = "run";

const MAX_FACT_VALUE_CHARS = 200;

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function timesLabel({ count }: { count: number }): string {
  return countLabel({ count, singular: "time" });
}

function failingHeadline({
  automation,
  stepName,
  count,
}: {
  automation: string;
  stepName: string | null;
  count: number;
}): StoredText {
  const m = automationProblemMessages;
  if (stepName && count > 1) {
    return toStoredText({ ref: m.failedRepeatedAtStep, params: { automation, times: timesLabel({ count }), step: stepName } });
  }
  if (stepName) return toStoredText({ ref: m.failedAtStep, params: { automation, step: stepName } });
  if (count > 1) return toStoredText({ ref: m.failedRepeated, params: { automation, times: timesLabel({ count }) } });
  return toStoredText({ ref: m.failed, params: { automation } });
}

/**
 * The plain-language story of an automation's latest failed run: the
 * automation and the failed step in the headline, how many runs failed in a
 * row, one finding (the failed step) with its error, and links to the run and
 * the automation. Only a failing run has a story: when a later run succeeds the
 * reporter sends none, so the platform keeps this one and freezes it at close
 * (the closed problem still names the step that failed).
 */
export function buildRunFailingStory({
  automationId,
  automationName,
  runId,
  error,
  failure,
}: {
  automationId: string;
  automationName: string;
  runId: string;
  error: string | null;
  failure: RunFailureContext | null;
}): ProblemStoryInput {
  const m = automationProblemMessages;
  const automation = automationName;
  const stepLabel = failure?.failedStep?.label ?? null;
  const count = failure?.consecutiveFailures ?? 1;
  const stepName = stepLabel ? (stepLabel.params?.["name"] ?? stepLabel.default) : null;
  const headline: StoredText = failingHeadline({
    automation,
    stepName: stepName === null ? null : String(stepName),
    count,
  });
  const itemId = failure?.failedStep?.path ?? RUN_FAILING_STORY_RUN_ITEM_ID;
  const itemLabel: StoredText =
    stepLabel ??
    toStoredText({
      ref: failure?.failedStep ? m.itemBuiltInStep : m.itemRun,
    });
  return {
    headline,
    findings: [
      {
        id: RUN_FAILING_STORY_GROUP_ID,
        symptom: toStoredText({ ref: m.symptomStepFailed }),
        items: [
          {
            id: itemId,
            label: itemLabel,
            context: toStoredText({ ref: m.itemStepContext, params: { automation } }),
            state: "failing",
            facts: [
              ...(error
                ? [
                    {
                      field: toStoredText({ ref: m.factError }),
                      value: clip(error, MAX_FACT_VALUE_CHARS),
                    },
                  ]
                : []),
              ...(count > 1
                ? [{ field: toStoredText({ ref: m.factFailedInARow }), value: { type: "number" as const, value: count } }]
                : []),
            ],
          },
        ],
      },
    ],
    links: [
      automationStoryLink({ automationId, automationName, role: "subject" }),
      automationRunStoryLink({ automationId, runId, role: "primary" }),
      automationStoryLink({
        automationId,
        automationName,
        role: "related",
        label: toStoredText({ ref: m.linkOpenAutomation }),
      }),
    ],
  };
}

/**
 * Turn finished runs into "Automation failing" reports: `failed` reports
 * bad, `success` clear; cancelled and skipped runs say nothing about health.
 * Deleted automations report nothing.
 */
export function createRunFailingReporter({
  handle,
  loadAutomationName,
  loadFailureContext,
  now = () => new Date(),
}: {
  handle: Pick<ProblemKindHandle<RunFailingKey, RunFailingEvidence>, "report">;
  loadAutomationName: (automationId: string) => Promise<string | null>;
  /** The failed step and the failure streak of a failed run (best-effort: a throw just drops them from the story). */
  loadFailureContext?: (args: { automationId: string; runId: string }) => Promise<RunFailureContext>;
  now?: () => Date;
}) {
  return async (run: FinishedRun): Promise<void> => {
    if (run.status !== "failed" && run.status !== "success") return;
    const name = await loadAutomationName(run.automationId);
    if (name === null) return;
    const error = truncate(run.errorMessage, MAX_ERROR_CHARS);
    const condition = run.status === "failed" ? "bad" : "clear";
    const failure =
      condition === "bad" && loadFailureContext
        ? await loadFailureContext({ automationId: run.automationId, runId: run.runId }).catch(
            () => null,
          )
        : null;
    const report = {
      key: { automationId: run.automationId },
      severity: "error" as const,
      title: `Automation failing: ${name}`,
      summary:
        `The latest run of automation **${name}** failed.` +
        // A known error in plain words; the raw text stays on the run itself.
        (error ? `\n\n${suggestFix({ error })?.reason ?? `Error: ${error}`}` : ""),
      evidence: {
        automationName: name,
        runId: run.runId,
        error,
        triggerEventId: run.triggerEventId,
      },
      observedAt: now(),
      sourceEventId: `${run.runId}:${run.status}`,
    };
    // No story on a clear: the platform keeps the failed-step story and freezes it at close.
    await handle.report(
      condition === "bad"
        ? {
            ...report,
            condition,
            story: buildRunFailingStory({
              automationId: run.automationId,
              automationName: name,
              runId: run.runId,
              error,
              failure,
            }),
          }
        : { ...report, condition },
    );
  };
}

/** Stable ids of the "Automation problem" story. */
export const AUTOMATION_PROBLEM_STORY_GROUP_ID = "reported";
export const AUTOMATION_PROBLEM_STORY_ITEM_ID = "details";

/** A fact name as stored text with a stable per-name key (so before/now match by name). */
function factField({ name }: { name: string }): StoredText {
  return {
    key: `automation.fact.${name.slice(0, 100)}`,
    default: "{name}",
    params: { name: name.slice(0, 100) },
  };
}

/** A fact of a step as a story value: a number stays a number, yes and no are words. */
function factValue({ value }: { value: string | number | boolean | null }): FactValue {
  if (value === null) return "None";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return { type: "number", value };
  return clip(value, MAX_FACT_VALUE_CHARS);
}

/**
 * The story of a problem an automation opened: the user's own title as the
 * headline, the facts the step attached as one finding, and links to the
 * automation and the run that last touched it.
 */
export function buildAutomationProblemStory({
  automationId,
  automationName,
  runId,
  title,
  facts,
  condition,
}: {
  automationId: string;
  automationName: string;
  runId: string;
  title: string;
  facts: Record<string, string | number | boolean | null>;
  condition: "bad" | "clear";
}): ProblemStoryInput {
  const m = automationProblemMessages;
  const entries = Object.entries(facts).slice(0, 6);
  return {
    headline: toStoredText({ ref: m.userProblemTitle, params: { title: clip(title, 300) } }),
    findings:
      entries.length === 0
        ? []
        : [
            {
              id: AUTOMATION_PROBLEM_STORY_GROUP_ID,
              symptom: toStoredText({
                ref: m.userSymptom,
                params: { automation: automationName },
              }),
              items: [
                {
                  id: AUTOMATION_PROBLEM_STORY_ITEM_ID,
                  label: toStoredText({ ref: m.userItemDetails }),
                  state: condition === "bad" ? "failing" : "ok",
                  facts: entries.map(([name, value]) => ({
                    field: factField({ name }),
                    value: factValue({ value }),
                  })),
                },
              ],
            },
          ],
    links: [
      automationStoryLink({ automationId, automationName, role: "subject" }),
      automationRunStoryLink({ automationId, runId, role: "primary" }),
    ],
  };
}

function lifecycleTitle({
  message,
  subject,
  fallback,
  noun,
}: {
  message: ProblemNotifyContext<ProblemKey, ProblemEvidence>["message"];
  subject: string;
  fallback: string;
  noun: string;
}): string {
  if (message === "recovered") return `Resolved: ${subject}`;
  if (message === "flapping") return `${noun} keeps coming back: ${subject}`;
  if (message === "still-open") return `Still open: ${subject}`;
  return fallback;
}

/** The `notifyFollowers` input for one "Automation failing" message. */
export function buildRunFailingDispatch({
  context,
  managerUserIds,
}: {
  context: ProblemNotifyContext<RunFailingKey, RunFailingEvidence>;
  /** Holders of the automation manage rule: they hear about it without a follow. */
  managerUserIds: readonly string[];
}) {
  const { message, problem, idempotencyKey, flapSummary } = context;
  const name = problem.evidenceLatest.automationName;
  const recovered = message === "recovered";
  return {
    alertTypeId: automationProblemsAlertType.id,
    stage: problemMessageStage({ message }),
    about: [automationProblemsAlertType.about(automationTarget, problem.key.automationId)],
    subjects: [
      createAutomationSubject({
        id: problem.key.automationId,
        name,
        url: resolveRoute(automationRoutes.routes.edit, { automationId: problem.key.automationId }),
      }),
    ],
    title: recovered
      ? `Automation recovered: ${name}`
      : message === "flapping"
        ? `Automation keeps failing: ${name}`
        : message === "still-open"
          ? `Automation still failing: ${name}`
          : problem.title,
    body: recovered
      ? `Automation **${name}** ran successfully again.` + (flapSummary ? ` It ${flapSummary}.` : "")
      : message === "flapping"
        ? `Automation **${name}** failed again shortly after a successful run. You will hear once it keeps working.`
        : (problem.summary ?? `Automation **${name}** is failing.`),
    importance: recovered ? ("info" as const) : severityImportance({ severity: problem.severity }),
    collapseKey: automationProblemCollapseKey(problem.key.automationId, "run-failing"),
    action: { label: "View problem", url: problem.href },
    idempotencyKey,
    ...(managerUserIds.length > 0 ? { defaultFollowerUserIds: [...managerUserIds] } : {}),
  };
}

// ─── Open problem / Close problem actions ─────────────────────────────────

/** A fact a step attaches to a problem (shown on the problem page). */
const FactValueSchema = z.union([z.string().max(2000), z.number(), z.boolean(), z.null()]);

const KEY_HELP = {
  summary: "Identifies the problem, so a later run can update or close the same one.",
  details:
    "Leave empty to use the system and environment (one problem per system and environment), or 'default' without a system. Use a fixed word such as db-latency when one automation tracks several things about the same system. Open and Close must use the same key, system and environment.",
  example: "db-latency",
};

const SYSTEM_HELP = {
  summary: "The system the problem is about (optional). It then shows on that system's page.",
  details:
    "Usually a template from the trigger, such as {{ trigger.payload.systemId }}. Leave empty for a problem that is not about one system.",
  example: "{{ trigger.payload.systemId }}",
};

const ENVIRONMENT_HELP = {
  summary: "The environment the problem is about (optional, needs a system).",
  details:
    "Leave empty when the problem is not tied to an environment; it then shows under every environment filter.",
  example: "{{ trigger.payload.environmentId }}",
};

const subjectFields = {
  key: configString({ "x-help": KEY_HELP })
    .max(AUTOMATION_PROBLEM_KEY_MAX)
    .optional()
    .describe("Problem key (empty: derived from the system and environment)"),
  systemId: configString({ "x-help": SYSTEM_HELP })
    .max(200)
    .optional()
    .describe("System id (optional)"),
  environmentId: configString({ "x-help": ENVIRONMENT_HELP })
    .max(200)
    .optional()
    .describe("Environment id (optional, needs a system)"),
  facts: withConfigMeta({
    schema: z.record(z.string().max(100), FactValueSchema),
    meta: {
      "x-help": {
        summary: "What you know right now, as name and value pairs. Shown on the problem page.",
        details:
          "The facts at open are kept next to the facts at close, so readers can compare later. Values may use {{ }} templates.",
        example: '{ "latencyMs": "{{ trigger.payload.value }}" }',
      },
    },
  })
    .optional()
    .describe("Facts shown on the problem page"),
};

export const openProblemConfigSchema = z.object({
  title: configString({
    "x-help": {
      summary: "What is wrong, in a few words. It is the problem's title and the notification title.",
      example: "Payments database is slow",
    },
  })
    .min(1)
    .max(300)
    .describe("Problem title"),
  severity: ProblemSeveritySchema.default("error").describe(
    "Severity: info, warning, error (default) or critical",
  ),
  summary: configString({
    "x-help": {
      summary: "A longer explanation (markdown), shown on the problem page and in notifications.",
    },
  })
    .max(20_000)
    .optional()
    .describe("Summary (markdown, optional)"),
  ...subjectFields,
});
export type OpenProblemConfig = z.infer<typeof openProblemConfigSchema>;

export const closeProblemConfigSchema = z.object({
  ...subjectFields,
  recoveryMinutes: z
    .number()
    .int()
    .min(0)
    .max(1440)
    .default(0)
    .describe(
      "Minutes it must stay fine before it closes (0: close now). Opening it again in that time continues the same problem silently.",
    ),
});

/** The `problem` artifact: what later steps and other automations reference. */
export const problemArtifactSchema = z.object({
  /** The problem id, or null when Close found nothing open. */
  problemId: z.string().nullable(),
  /** The permalink page path (`/problems/<id>`), or null. */
  href: z.string().nullable(),
  /** The state after the step: open, recovering, flapping, closed, or null. */
  state: ProblemStateSchema.nullable(),
  kindId: z.string(),
  /** The problem key the step used (explicit or derived). */
  key: z.string(),
  systemId: entityRef(RUN_SUBJECT_KINDS.system).nullable(),
  environmentId: entityRef(RUN_SUBJECT_KINDS.environment).nullable(),
  title: z.string().nullable(),
});
export type ProblemArtifact = z.infer<typeof problemArtifactSchema>;

export const problemArtifactType = defineArtifactType({
  id: "problem",
  label: "Problem",
  description:
    "The problem that the step opened or closed, with a link to its page.",
  schema: problemArtifactSchema,
});

function blankToNull(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed || null;
}

/** The problem key a step addresses, plus the issues that make it invalid. */
export function resolveProblemSubject({
  automationId,
  config,
}: {
  automationId: string;
  config: Pick<OpenProblemConfig, "key" | "systemId" | "environmentId">;
}): { key: ProblemKey; issues: string[] } {
  const systemId = blankToNull(config.systemId);
  const environmentId = blankToNull(config.environmentId);
  const issues: string[] = [];
  if (environmentId && !systemId) {
    issues.push("environmentId is set without a systemId: an environment needs a system. Set systemId or clear environmentId.");
  }
  const key = deriveAutomationProblemKey({ key: config.key, systemId, environmentId });
  if (key.length > AUTOMATION_PROBLEM_KEY_MAX) {
    issues.push(`The problem key is longer than ${AUTOMATION_PROBLEM_KEY_MAX} characters. Use a shorter key.`);
  }
  return { key: { automationId, key, systemId, environmentId }, issues };
}

function factIssues(facts: Record<string, unknown> | undefined): string[] {
  if (facts && Object.keys(facts).length > MAX_FACTS) {
    return [`At most ${MAX_FACTS} facts per step; got ${Object.keys(facts).length}.`];
  }
  return [];
}

function artifactOf({
  key,
  result,
  title,
}: {
  key: ProblemKey;
  result: { problemId: string | null; href: string | null; state: ProblemArtifact["state"] };
  title: string | null;
}): ProblemArtifact {
  return {
    problemId: result.problemId,
    href: result.href,
    state: result.state,
    kindId: automationProblem.id,
    key: key.key,
    systemId: key.systemId,
    environmentId: key.environmentId,
    title,
  };
}

/**
 * Why the step may not open or close a problem about its system (empty: it
 * may). A problem without a system is the automation's own.
 */
async function systemProblems({
  key,
  runAsAccess,
}: {
  key: ProblemKey;
  runAsAccess: RunAsAccess | undefined;
}): Promise<string[]> {
  if (!key.systemId) return [];
  return runAsProblems({
    runAsAccess,
    requires: [{ rule: systemRule("operate"), ids: [key.systemId] }],
  });
}

export interface ProblemActionDeps {
  /** The "Automation problem" kind handle (registered in init). */
  handle: Pick<ProblemKindHandle<ProblemKey, ProblemEvidence>, "report" | "findActive">;
  /** The automation's name, or null when it no longer exists. */
  loadAutomationName: (automationId: string) => Promise<string | null>;
  now?: () => Date;
}

/**
 * "Open problem": open (or update) the problem of this automation and key.
 * Running it again while the problem is open updates its severity, title and
 * facts; a severity increase sends one "escalated" message.
 */
export function createOpenProblemAction({ handle, loadAutomationName, now = () => new Date() }: ProblemActionDeps) {
  return defineAction({
    id: "open_problem",
    label: "Open problem",
    description:
      "Open a problem (or update the open one) with a title, severity, optional system and environment, and facts. Its result is the problem, with its id and link.",
    category: "Problems",
    icon: "CircleExclamationPoint",
    config: new Versioned({ version: 1, schema: openProblemConfigSchema }),
    produces: problemArtifactType,
    dryRun: async ({ config, automationId, runAsAccess }) => {
      const { key, issues } = resolveProblemSubject({ automationId, config });
      const problems = [...issues, ...factIssues(config.facts)];
      if (problems.length > 0) return dryRunProblems({ problems });
      const denied = await systemProblems({ key, runAsAccess });
      if (denied.length > 0) return dryRunProblems({ problems: denied });
      const active = await handle.findActive(key);
      const about = key.systemId
        ? ` about this system${key.environmentId ? " (for one environment)" : ""}`
        : "";
      // A derived key holds record ids; only a key the author wrote is shown.
      const authored = config.key?.trim() ? config.key.trim() : undefined;
      return dryRunPlan({
        summary: active
          ? `Would update the open problem "${active.title}"${authored ? ` (key ${authored})` : ""} to "${config.title}" (${config.severity}). Nothing was changed.`
          : `Would open the problem "${config.title}" (${config.severity})${about}${authored ? `, key ${authored}` : ""}. Nothing was changed.`,
        payload: { key, title: config.title, severity: config.severity, facts: config.facts ?? {} },
        artifact: artifactOf({
          key,
          result: {
            problemId: active?.id ?? null,
            href: active?.href ?? null,
            state: active?.state ?? "open",
          },
          title: config.title,
        }),
      });
    },
    execute: async ({ config, automationId, runId, logger, runAsAccess }) => {
      const { key, issues } = resolveProblemSubject({ automationId, config });
      const problems = [...issues, ...factIssues(config.facts)];
      if (problems.length > 0) return { ok: false, error: problems.join(" ") };
      const refused = refusedBy({
        problems: await systemProblems({ key, runAsAccess }),
      });
      if (refused) return refused;
      const automationName = (await loadAutomationName(automationId)) ?? "Unknown automation";
      const result = await handle.report({
        key,
        condition: "bad",
        severity: config.severity,
        title: config.title,
        ...(blankToNull(config.summary) ? { summary: config.summary } : {}),
        evidence: { automationName, runId, facts: config.facts ?? {} },
        story: buildAutomationProblemStory({
          automationId,
          automationName,
          runId,
          title: config.title,
          facts: config.facts ?? {},
          condition: "bad",
        }),
        observedAt: now(),
        sourceEventId: `${runId}:open:${key.key}`,
      });
      logger.info(`Problem ${result.problemId ?? "?"} is ${result.state ?? "unchanged"} (key ${key.key})`);
      return {
        ok: true,
        ...(result.problemId ? { externalId: result.problemId } : {}),
        artifactKey: key.systemId ?? key.key,
        artifact: artifactOf({ key, result, title: config.title }),
      };
    },
  });
}

/**
 * "Close problem": the trouble is over. The problem closes after
 * `recoveryMinutes` (0: now). Closing a key with nothing open succeeds and
 * changes nothing.
 */
export function createCloseProblemAction({ handle, loadAutomationName, now = () => new Date() }: ProblemActionDeps) {
  return defineAction({
    id: "close_problem",
    label: "Close problem",
    description:
      "Close the problem an Open problem step opened (same key, system and environment). Its result is the problem, with its final state.",
    category: "Problems",
    icon: "CircleCheck",
    config: new Versioned({ version: 1, schema: closeProblemConfigSchema }),
    produces: problemArtifactType,
    dryRun: async ({ config, automationId, runAsAccess }) => {
      const { key, issues } = resolveProblemSubject({ automationId, config });
      const problems = [...issues, ...factIssues(config.facts)];
      if (problems.length > 0) return dryRunProblems({ problems });
      const denied = await systemProblems({ key, runAsAccess });
      if (denied.length > 0) return dryRunProblems({ problems: denied });
      const active = await handle.findActive(key);
      return dryRunPlan({
        summary: active
          ? `Would close the problem "${active.title}" (key ${key.key})${config.recoveryMinutes > 0 ? ` after ${config.recoveryMinutes} min without a new Open` : ""}. Nothing was changed.`
          : `No problem with key ${key.key} is open; closing would change nothing.`,
        payload: { key, recoveryMinutes: config.recoveryMinutes },
        artifact: artifactOf({
          key,
          result: {
            problemId: active?.id ?? null,
            href: active?.href ?? null,
            state: active ? (config.recoveryMinutes > 0 ? "recovering" : "closed") : null,
          },
          title: active?.title ?? null,
        }),
      });
    },
    execute: async ({ config, automationId, runId, logger, runAsAccess }) => {
      const { key, issues } = resolveProblemSubject({ automationId, config });
      const problems = [...issues, ...factIssues(config.facts)];
      if (problems.length > 0) return { ok: false, error: problems.join(" ") };
      const refused = refusedBy({
        problems: await systemProblems({ key, runAsAccess }),
      });
      if (refused) return refused;
      const active = await handle.findActive(key);
      if (!active) {
        logger.info(`No open problem with key ${key.key}; nothing to close`);
        return {
          ok: true,
          artifact: artifactOf({ key, result: { problemId: null, href: null, state: null }, title: null }),
        };
      }
      const automationName = (await loadAutomationName(automationId)) ?? "Unknown automation";
      const result = await handle.report({
        key,
        condition: "clear",
        title: active.title,
        evidence: { automationName, runId, facts: config.facts ?? {} },
        story: buildAutomationProblemStory({
          automationId,
          automationName,
          runId,
          title: active.title,
          facts: config.facts ?? {},
          condition: "clear",
        }),
        observedAt: now(),
        sourceEventId: `${runId}:close:${key.key}`,
        recoveryMs: config.recoveryMinutes * 60_000,
      });
      logger.info(`Problem ${active.id} is ${result.state ?? "unchanged"} (key ${key.key})`);
      return {
        ok: true,
        externalId: active.id,
        artifactKey: key.systemId ?? key.key,
        artifact: artifactOf({ key, result, title: active.title }),
      };
    },
  });
}

/** The `notifyFollowers` input for one "Automation problem" message. */
export function buildAutomationProblemDispatch({
  context,
}: {
  context: ProblemNotifyContext<ProblemKey, ProblemEvidence>;
}) {
  const { message, problem, idempotencyKey, flapSummary } = context;
  const name = problem.evidenceLatest.automationName;
  const recovered = message === "recovered";
  return {
    alertTypeId: automationProblemsAlertType.id,
    stage: problemMessageStage({ message }),
    about: [automationProblemsAlertType.about(automationTarget, problem.key.automationId)],
    subjects: [
      createAutomationSubject({
        id: problem.key.automationId,
        name,
        url: resolveRoute(automationRoutes.routes.edit, { automationId: problem.key.automationId }),
      }),
    ],
    ...(problem.environmentId ? { originEnvironmentId: problem.environmentId } : {}),
    title: lifecycleTitle({ message, subject: problem.title, fallback: problem.title, noun: "Problem" }),
    body: recovered
      ? `Closed by automation **${name}**.` + (flapSummary ? ` It ${flapSummary}.` : "")
      : message === "flapping"
        ? `Opened again by automation **${name}** shortly after it closed. You will hear once it stays closed.`
        : (problem.summary ?? `Opened by automation **${name}**.`),
    importance: recovered ? ("info" as const) : severityImportance({ severity: problem.severity }),
    collapseKey: automationProblemCollapseKey(problem.key.automationId, problem.key.key),
    action: { label: "View problem", url: problem.href },
    idempotencyKey,
  };
}
