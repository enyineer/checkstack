import type { ItemDraft, RunExplanationDraft } from "./draft";
import type { FilterRegistry } from "@checkstack/template-engine";
import { countLabel } from "@checkstack/common";
import type {
  AutomationDefinition,
  AutomationRun,
  AutomationRunStep,
  Condition,
  RunExplanation,
  RunResult,
  RunSubject,
  Trigger,
} from "@checkstack/automation-common";
import {
  CONDITION_GATE_MESSAGE,
  CloseArtifactStepResultSchema,
  explain,
  failedRunSteps,
  isRunOver,
  settleWaits,
  joinExplanation,
  runHasStarted,
  runResult,
  FindArtifactStepResultSchema,
  normalizeRunSubject,
} from "@checkstack/automation-common";
import { buildInitialScope } from "../dispatch/scope";
import { explainFilter } from "./explain-filter";
import {
  describeHealthSource,
  explainCondition,
  type ConditionExplanation,
} from "./explain-condition";
import { readConditionRecord } from "../dispatch/condition-reads";
import type { ExplainStateScope } from "./explain-state";
import { suggestFix } from "./fix-hints";
import { noNames, type ReaderName } from "./reader-names";
import { shortError, stepName } from "../run-problem";

export interface ExplainRunArgs {
  run: AutomationRun;
  steps: readonly AutomationRunStep[];
  definition: AutomationDefinition;
  /** Artifacts keyed like the run scope (type and action id). */
  artifacts: Record<string, unknown>;
  filters: FilterRegistry;
  /**
   * Live state to evaluate against (the run's saved scope, or a live health
   * read). Omitted: conditions see only the trigger payload and artifacts.
   */
  state?: ExplainStateScope;
  /** Display name of a trigger event or action (falls back to the id). */
  displayName: (args: { kind: "trigger" | "action"; id: string }) => string;
  /** Names of systems and environments as the reader may see them. */
  names?: ReaderName;
}

function findTrigger({
  definition,
  run,
}: {
  definition: AutomationDefinition;
  run: AutomationRun;
}): Trigger | undefined {
  return (
    definition.triggers.find((t) => t.id === run.triggerId) ??
    definition.triggers.find(
      (t) =>
        t.event.replaceAll(/[^a-z0-9]+/gi, "_").toLowerCase() === run.triggerId,
    ) ??
    definition.triggers.find((t) => t.event === run.triggerEventId)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The condition (text or structured) of the guard step that stopped the run:
 * the action with the step's id at any nesting level, else the top-level
 * action at the step's path.
 */
function findGuardCondition({
  definition,
  step,
}: {
  definition: AutomationDefinition;
  step: AutomationRunStep;
}): Condition | undefined {
  const byId = (value: unknown): Condition | undefined => {
    if (Array.isArray(value)) {
      for (const entry of value) {
        const found = byId(entry);
        if (found !== undefined) return found;
      }
      return undefined;
    }
    if (!isRecord(value)) return undefined;
    if (value.id === step.actionId && "condition" in value) {
      return value.condition as Condition;
    }
    for (const child of Object.values(value)) {
      if (typeof child === "object" && child !== null) {
        const found = byId(child);
        if (found !== undefined) return found;
      }
    }
    return undefined;
  };
  if (step.actionId) {
    const found = byId(definition.actions);
    if (found !== undefined) return found;
  }
  const top = /^actions\[(\d+)\]$/.exec(step.actionPath);
  const candidate = top
    ? (definition.actions[Number(top[1])] as unknown)
    : undefined;
  return isRecord(candidate) && "condition" in candidate
    ? (candidate.condition as Condition)
    : undefined;
}

const VERDICT_BY_RESULT: Record<
  RunResult,
  RunExplanation["verdict"]
> = {
  success: "succeeded",
  finished_with_errors: "finished_with_errors",
  failed: "failed",
  cancelled: "cancelled",
  running: "running",
  pending: "waiting",
  waiting: "waiting",
  skipped: "skipped",
};

/**
 * Explain one run in plain language, from data already persisted: which
 * trigger fired and with what, whether its filter holds against that payload
 * (with the actual values), and for every step what happened, why a failed one
 * failed and what to try. Pure so it is tested without a database.
 */
export function explainRun(args: ExplainRunArgs): RunExplanationDraft {
  const { run, definition, filters, displayName, names = noNames } = args;
  const steps = settleWaits({ runStatus: run.status, steps: args.steps });
  const items: ItemDraft[] = [];
  const triggerName = displayName({ kind: "trigger", id: run.triggerEventId });
  const trigger = findTrigger({ definition, run });

  const started = runHasStarted(run);
  const systems = (run.subject?.systems ?? []).map((id) => names({ kind: "system", id }));
  items.push({
    kind: "trigger",
    tone: "info",
    title: started
      ? startedBecause({
          name: triggerName,
          systems,
          isOutcome: trigger?.target !== undefined,
        })
      : queuedBy({ name: triggerName, systems }),
    detail: joinExplanation([
      started ? explain`At ${run.startedAt}.` : explain`The event arrived at ${run.startedAt}.`,
      trigger?.target ? explainOutcomeFiring({ trigger, payload: run.triggerPayload }) : undefined,
    ]),
  });

  const scope = buildInitialScope({
    triggerId: run.triggerId,
    triggerEventId: run.triggerEventId,
    payload: run.triggerPayload,
    startedAt: run.startedAt,
    subject: run.subject ?? undefined,
  });

  if (trigger?.filter) {
    // Dispatch evaluates the filter over the health-enriched scope.
    const health = args.state?.values.health;
    const result = explainFilter({
      filter: trigger.filter,
      scope: health === undefined ? scope : { ...scope, health },
      filters,
      names,
    });
    if (result.passed === false) {
      items.push({
        kind: "filter",
        tone: "warn",
        title: "The filter does not match what started this run",
        detail: "The filter was probably changed after this run.",
        clauses: result.clauses,
      });
    } else if (result.passed === true) {
      items.push({
        kind: "filter",
        tone: "ok",
        title: "The filter matched",
        clauses: result.clauses,
      });
    }
  }

  const failed = failedRunSteps(steps);
  for (const step of steps) {
    items.push(explainStep({ step, args, scope }));
  }

  if (run.status === "failed" && run.errorMessage && !steps.some((s) => s.status === "failed")) {
    const hint = suggestFix({ error: run.errorMessage });
    items.push({
      kind: "run",
      tone: "error",
      title: steps.length === 0 ? "The run failed before any step ran" : "The run failed",
      detail: hint?.reason ?? shortError(run.errorMessage),
      error: run.errorMessage,
      suggestion: hint?.suggestion,
    });
  }

  return {
    verdict: VERDICT_BY_RESULT[runResult({ status: run.status, failedSteps: failed.length })],
    headline: headline({ run, steps, failed, displayName }),
    items,
    ...(run.subject ? { subject: run.subject } : {}),
  };
}

/** For a run that never started: nothing was "started by" the trigger. */
function queuedBy({ name, systems }: { name: string; systems: readonly string[] }): string {
  const about = systems.join(", ");
  return about ? `Queued by "${name}" for ${about}` : `Queued by "${name}"`;
}

/** `System goes down` about Orders API -> "Started because Orders API goes down". */
function startedBecause({
  name,
  systems,
  isOutcome,
}: {
  name: string;
  systems: readonly string[];
  isOutcome: boolean;
}): string {
  const about = systems.join(", ");
  if (isOutcome && systems.length === 1 && name.startsWith("System ")) {
    return `Started because ${about} ${name.slice("System ".length)}`;
  }
  return about ? `Started by "${name}" for ${about}` : `Started by "${name}"`;
}

/** "2 worked, 1 failed, 1 was skipped" over the steps that say something. */
function countSteps({
  steps,
  failed,
}: {
  steps: readonly AutomationRunStep[];
  failed: readonly AutomationRunStep[];
}): string {
  const worked = steps.filter((s) => s.status === "success").length;
  const skipped = steps.filter((s) => s.status === "skipped").length;
  const parts = [`${worked} ${failed.length > 0 ? "" : worked === 1 ? "step " : "steps "}worked`];
  if (failed.length > 0) parts.unshift(`${failed.length} failed`);
  if (skipped > 0) parts.push(`${skipped} ${skipped === 1 ? "was" : "were"} skipped`);
  return parts.join(", ");
}

function headline({
  run,
  steps,
  failed,
  displayName,
}: Pick<ExplainRunArgs, "run" | "steps" | "displayName"> & {
  failed: readonly AutomationRunStep[];
}): string {
  switch (run.status) {
    case "success": {
      const [first] = failed;
      if (first) {
        const name = stepName({ step: first, displayName });
        return failed.length === 1
          ? `The run finished, but 1 step failed: ${name}. ${countSteps({ steps, failed: [] })}.`
          : `The run finished, but ${failed.length} steps failed. ${countSteps({ steps, failed: [] })}.`;
      }
      if (steps.some((s) => s.status === "failed" && s.errorMessage === CONDITION_GATE_MESSAGE)) {
        return "The run ended early, because a condition was not met. This is not an error.";
      }
      return steps.length === 0
        ? "The run finished. It had no step to do."
        : `The run finished and nothing failed. ${countSteps({ steps, failed })}.`;
    }
    case "failed": {
      const cause = failed.findLast((s) => s.errorMessage === run.errorMessage) ?? failed.at(-1);
      return cause
        ? `The run failed at "${stepName({ step: cause, displayName })}".`
        : "The run failed.";
    }
    case "cancelled": {
      return runHasStarted(run)
        ? "The run was canceled before it finished."
        : "The run was canceled before it started.";
    }
    case "waiting": {
      return failed.length > 0
        ? `The run is waiting. ${countLabel({ count: failed.length, singular: "step" })} failed so far.`
        : "The run is waiting.";
    }
    case "pending": {
      return "Waiting for the run before it. It starts when that run ends.";
    }
    case "skipped": {
      return "The run was skipped and did nothing.";
    }
    default: {
      return failed.length > 0
        ? `The run is still going. ${countLabel({ count: failed.length, singular: "step" })} failed so far.`
        : "The run is still going.";
    }
  }
}

function explainStep({
  step,
  args,
  scope,
}: {
  step: AutomationRunStep;
  args: ExplainRunArgs;
  scope: Record<string, unknown>;
}): ItemDraft {
  const title = stepName({ step, displayName: args.displayName });
  const names = args.names ?? noNames;
  const base = { kind: "step" as const, actionPath: step.actionPath };

  if (step.status === "failed" && step.errorMessage === CONDITION_GATE_MESSAGE) {
    return conditionGateItem({ step, title, args, scope, base });
  }
  if (step.status === "success" && step.actionKind === "set_subject") {
    return subjectChangeItem({ step, base, names });
  }
  if (step.status === "success" && step.actionKind === "find_artifact") {
    const item = findArtifactItem({ step, title, base });
    if (item) return item;
  }
  if (step.status === "success" && step.actionKind === "close_artifact") {
    const item = closeArtifactItem({ step, title, base });
    if (item) return item;
  }
  if (step.status === "success" && isRecord(step.resultPayload) && typeof step.resultPayload.stopped === "string") {
    return {
      ...base,
      tone: "info",
      title: `${title} ended the run`,
      detail: step.resultPayload.stopped,
      suggestion:
        "Use a trigger that is about a system, or add a \"Set this run's system\" step before it.",
    };
  }
  switch (step.status) {
    case "success": {
      return {
        ...base,
        tone: "ok",
        title: `${title} worked`,
        detail:
          step.attempts > 1 ? `It took ${step.attempts} tries.` : undefined,
      };
    }
    case "failed": {
      const error = step.errorMessage;
      const hint = error ? suggestFix({ error }) : undefined;
      return {
        ...base,
        tone: "error",
        title: `${title} failed`,
        detail: hint?.reason ?? (error ? shortError(error) : "It gave no reason."),
        suggestion: hint?.suggestion,
        error,
      };
    }
    case "skipped": {
      return {
        ...base,
        tone: "info",
        title: `${title} was skipped`,
        detail: skipReason(step.errorMessage),
      };
    }
    case "waiting": {
      if (isRunOver(args.run.status)) {
        return { ...base, tone: "info", title: `${title} was still waiting when the run ended` };
      }
      return {
        ...base,
        tone: "info",
        title: `${title} is waiting`,
        detail: "The run goes on when what it waits for happens, or the time is over.",
      };
    }
    default: {
      return { ...base, tone: "info", title: `${title} is running` };
    }
  }
}

function describeSubject({ subject, names }: { subject: RunSubject; names: ReaderName }): string {
  if (subject.systems.length === 0) return "no system";
  const systems = subject.systems.map((id) => names({ kind: "system", id })).join(", ");
  return subject.environment
    ? `${systems} in ${names({ kind: "environment", id: subject.environment })}`
    : systems;
}

/** A step that sets the run's systems: what the run was about before and after. */
function subjectChangeItem({
  step,
  base,
  names,
}: {
  step: AutomationRunStep;
  base: { kind: "step"; actionPath: string };
  names: ReaderName;
}): ItemDraft {
  const recorded = isRecord(step.resultPayload) ? step.resultPayload.subject : undefined;
  const change = isRecord(recorded) ? recorded : {};
  const before = normalizeRunSubject(change.before);
  const after = normalizeRunSubject(change.after);
  return {
    ...base,
    tone: after.systems.length === 0 ? "warn" : "ok",
    title: `The run is now about ${describeSubject({ subject: after, names })}`,
    detail: `Before, it was about ${describeSubject({ subject: before, names })}.`,
  };
}

/** A find_artifact step: what it searched and what it bound. */
function findArtifactItem({
  step,
  title,
  base,
}: {
  step: AutomationRunStep;
  title: string;
  base: { kind: "step"; actionPath: string };
}): ItemDraft | undefined {
  const recorded = isRecord(step.resultPayload) ? step.resultPayload.find : undefined;
  const parsed = FindArtifactStepResultSchema.safeParse(recorded);
  if (!parsed.success) return undefined;
  const { search, match } = parsed.data;
  if (!match) {
    return {
      ...base,
      tone: "info",
      title: `${title}: nothing found`,
      detail: `There was no ${search.state === "any" ? "" : `${search.state} `}result to pick up.`,
      suggestion: "Add a \"Choose\" step after it, so the run knows what to do in this case.",
    };
  }
  return {
    ...base,
    tone: "ok",
    title: `${title}: found one`,
    detail: explain`${
      search.source === "this automation"
        ? "This automation"
        : "Another automation"
    } created it at ${new Date(match.createdAt)}.${match.closed ? " It is closed by now." : ""}`,
  };
}

/** A close_artifact step: what it closed, or why nothing. */
function closeArtifactItem({
  step,
  title,
  base,
}: {
  step: AutomationRunStep;
  title: string;
  base: { kind: "step"; actionPath: string };
}): ItemDraft | undefined {
  const recorded = isRecord(step.resultPayload) ? step.resultPayload.close : undefined;
  const parsed = CloseArtifactStepResultSchema.safeParse(recorded);
  if (!parsed.success) return undefined;
  return parsed.data.closed
    ? {
        ...base,
        tone: "ok",
        title: `${title}: closed`,
        detail: "Later runs no longer find it as open.",
      }
    : {
        ...base,
        tone: "info",
        title: `${title}: nothing to close`,
        detail: parsed.data.reason,
      };
}

function skipReason(message: string | undefined): string {
  if (message === "disabled") return "This step is switched off.";
  return message ?? "It was not needed in this run.";
}

function conditionGateItem({
  step,
  title,
  args,
  scope,
  base,
}: {
  step: AutomationRunStep;
  title: string;
  args: ExplainRunArgs;
  scope: Record<string, unknown>;
  base: { kind: "step"; actionPath: string };
}): ItemDraft {
  const condition = findGuardCondition({
    definition: args.definition,
    step,
  });
  // Prefer what the step recorded when it checked the condition; then the
  // run's saved scope (kept only while it runs or waits); then live health.
  const recorded = readConditionRecord(step.resultPayload);
  let explanation: ConditionExplanation | undefined;
  if (condition !== undefined) {
    explanation = recorded
      ? explainCondition({
          condition,
          scope: { ...scope, artifacts: args.artifacts, ...recorded.values },
          filters: args.filters,
          clock: {
            now: new Date(recorded.evaluatedAt),
          },
          healthNote: describeHealthSource({ source: "step-record", subject: "run" }),
          names: args.names,
        })
      : explainCondition({
          condition,
          // The saved scope replaces the rebuilt parts wholesale: its
          // `variables`, runtime-shaped `artifacts` and `health` are what
          // the guard read.
          scope: { ...scope, artifacts: args.artifacts, ...args.state?.values },
          filters: args.filters,
          // The step row is created right before the condition is checked,
          // so its start is the check time; its finish bounds it.
          clock: {
            now: step.startedAt,
            until: step.finishedAt,
          },
          healthNote: args.state
            ? describeHealthSource({ source: args.state.source, subject: "run" })
            : undefined,
          names: args.names,
        });
  }
  const notes = [
    "The condition was not met, so the steps after it did not run. This is not an error.",
  ];
  if (recorded) {
    if (recorded.traceMismatch) {
      notes.push(
        "Some of the values below may be missing.",
      );
    }
    if (recorded.omitted?.length) {
      notes.push("Some values were too large to keep.");
    }
    if (explanation?.passed === true) {
      notes.push(
        "With the values that were kept the condition is met, so a value it needed was probably hidden as a secret.",
      );
    }
  }
  const clauses = explanation?.clauses;
  return {
    ...base,
    tone: "warn",
    title: `${title} ended the run on purpose`,
    detail: notes.join(" "),
    clauses,
  };
}

/**
 * For a trigger that counts its systems ("first" or "all" of them): how many
 * were affected when it started the run.
 */
export function explainOutcomeFiring({
  trigger,
  payload,
}: {
  trigger: Trigger;
  payload: Record<string, unknown>;
}): string | undefined {
  const behavior = trigger.behavior ?? "each";
  if (behavior === "each") return undefined;
  const members = isRecord(payload.members) ? payload.members : undefined;
  const again =
    behavior === "all"
      ? "It starts again after one of them recovered and all are affected again."
      : "It starts again after all of them recovered.";
  return typeof members?.holding === "number" && typeof members.total === "number"
    ? `${members.holding} of ${members.total} chosen systems were affected. ${again}`
    : again;
}
