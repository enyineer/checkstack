import type { FilterRegistry } from "@checkstack/template-engine";
import { formatInstant } from "./format-instant";
import { countLabel } from "@checkstack/common";
import type {
  AutomationDefinition,
  AutomationRun,
  AutomationRunStep,
  Condition,
  ExplanationItem,
  RunExplanation,
  RunSubject,
  Trigger,
} from "@checkstack/automation-common";
import {
  CloseArtifactStepResultSchema,
  FindArtifactStepResultSchema,
  normaliseRunSubject,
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

/** The fixed engine message for a `condition` step that stopped the run. */
const CONDITION_GATE_MESSAGE = "condition gate failed";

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

const VERDICT_BY_STATUS: Record<
  AutomationRun["status"],
  RunExplanation["verdict"]
> = {
  success: "succeeded",
  failed: "failed",
  cancelled: "cancelled",
  running: "running",
  pending: "running",
  waiting: "waiting",
  skipped: "skipped",
};

/**
 * Explain one run in plain language, from data already persisted: which
 * trigger fired and with what, whether its filter holds against that payload
 * (with the actual values), and for every step what happened, why a failed one
 * failed and what to try. Pure so it is tested without a database.
 */
export function explainRun(args: ExplainRunArgs): RunExplanation {
  const { run, steps, definition, filters, displayName } = args;
  const items: ExplanationItem[] = [];
  const triggerName = displayName({ kind: "trigger", id: run.triggerEventId });
  const trigger = findTrigger({ definition, run });

  items.push({
    kind: "trigger",
    tone: "info",
    title: `Started by "${triggerName}"`,
    detail: `The trigger fired at ${formatInstant({ date: run.startedAt })}. Every step can use its data.`,
  });
  const subject = subjectItem(run);
  if (subject) items.push(subject);

  const scope = buildInitialScope({
    triggerId: run.triggerId,
    triggerEventId: run.triggerEventId,
    payload: run.triggerPayload,
    startedAt: run.startedAt,
    subject: run.subject ?? undefined,
  });

  if (trigger?.target) {
    items.push(...explainOutcomeFiring({ trigger, payload: run.triggerPayload }));
  }

  if (trigger?.filter) {
    // Dispatch evaluates the filter over the health-enriched scope.
    const health = args.state?.values.health;
    const result = explainFilter({
      filter: trigger.filter,
      scope: health === undefined ? scope : { ...scope, health },
      filters,
    });
    if (result.passed === false) {
      items.push({
        kind: "filter",
        tone: "warn",
        title: "The trigger filter does not match this event's data",
        detail:
          "The run started anyway, so the filter probably read live state that has changed since, or was edited after the run.",
        clauses: result.clauses,
      });
    } else if (result.passed === true) {
      items.push({
        kind: "filter",
        tone: "ok",
        title: "The trigger filter matched",
        detail: `Only events where ${trigger.filter} start this automation.`,
        clauses: result.clauses,
      });
    }
  }

  for (const step of steps) {
    items.push(explainStep({ step, args, scope }));
  }

  if (run.status === "failed" && run.errorMessage && !steps.some((s) => s.status === "failed")) {
    const hint = suggestFix({ error: run.errorMessage });
    items.push({
      kind: "run",
      tone: "error",
      title: "The run failed before any step ran",
      detail: hint ? `${hint.reason} (${run.errorMessage})` : run.errorMessage,
      suggestion: hint?.suggestion,
    });
  }

  return {
    verdict: VERDICT_BY_STATUS[run.status],
    headline: headline({ run, steps, displayName }),
    items,
    ...(run.subject ? { subject: run.subject } : {}),
  };
}

function headline({
  run,
  steps,
  displayName,
}: Pick<ExplainRunArgs, "run" | "steps" | "displayName">): string {
  const failed = steps.find((s) => s.status === "failed");
  switch (run.status) {
    case "success": {
      return `The run finished successfully (${steps.filter((s) => s.status === "success").length} of ${countLabel({ count: steps.length, singular: "step" })} ran).`;
    }
    case "failed": {
      return failed
        ? `The run failed at "${stepTitle({ step: failed, displayName })}".`
        : "The run failed.";
    }
    case "cancelled": {
      return "The run was cancelled before it finished.";
    }
    case "waiting": {
      return "The run is paused, waiting for an event, a condition or a delay.";
    }
    case "skipped": {
      return "The run was skipped and did nothing.";
    }
    default: {
      return "The run is still in progress.";
    }
  }
}

function stepTitle({
  step,
  displayName,
}: {
  step: AutomationRunStep;
  displayName: ExplainRunArgs["displayName"];
}): string {
  if (step.providerActionId) {
    return displayName({ kind: "action", id: step.providerActionId });
  }
  return step.actionId ?? step.actionKind;
}

function explainStep({
  step,
  args,
  scope,
}: {
  step: AutomationRunStep;
  args: ExplainRunArgs;
  scope: Record<string, unknown>;
}): ExplanationItem {
  const title = stepTitle({ step, displayName: args.displayName });
  const base = { kind: "step" as const, actionPath: step.actionPath };

  if (step.status === "failed" && step.errorMessage === CONDITION_GATE_MESSAGE) {
    return conditionGateItem({ step, title, args, scope, base });
  }
  if (step.status === "success" && step.actionKind === "set_subject") {
    return subjectChangeItem({ step, title, base });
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
      title: `${title} stopped the run`,
      detail: step.resultPayload.stopped,
      suggestion:
        "Add a step that sets the run's systems before it, use a trigger that is about a system, or change \"If the run has no system\" on the condition.",
    };
  }
  switch (step.status) {
    case "success": {
      return {
        ...base,
        tone: "ok",
        title: `${title} succeeded`,
        detail:
          step.attempts > 1 ? `It took ${step.attempts} attempts.` : undefined,
      };
    }
    case "failed": {
      const error = step.errorMessage ?? "The step failed without a message.";
      const hint = suggestFix({ error });
      return {
        ...base,
        tone: "error",
        title: `${title} failed`,
        detail: hint ? `${hint.reason} The error was: ${error}` : error,
        suggestion: hint?.suggestion,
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
      return {
        ...base,
        tone: "info",
        title: `${title} is waiting`,
        detail: "The run resumes when the awaited event, condition or delay is done.",
      };
    }
    default: {
      return { ...base, tone: "info", title: `${title} is ${step.status}` };
    }
  }
}

function describeSubject(subject: RunSubject): string {
  if (subject.systems.length === 0) return "no system";
  const systems = subject.systems.join(", ");
  return subject.environment ? `${systems} (environment ${subject.environment})` : systems;
}

/** The "This run's system" item: what the run is about, from its stored subject. */
function subjectItem(run: AutomationRun): ExplanationItem | undefined {
  if (run.subject === null || run.subject === undefined) return undefined;
  if (run.subject.systems.length === 0) {
    return {
      kind: "trigger",
      tone: "info",
      title: "This run has no system",
      detail:
        "The trigger is not about a system, so conditions on this run's system use their \"If the run has no system\" setting. A step that sets the run's systems can make the run about systems.",
    };
  }
  return {
    kind: "trigger",
    tone: "info",
    title: `This run's ${run.subject.systems.length === 1 ? "system" : "systems"}: ${describeSubject(run.subject)}`,
    detail:
      "Resolved when the run started, or changed by a step that sets the run's systems. Conditions on this run's system read these systems.",
  };
}

/** A step that sets the run's systems: what the run was about before and after. */
function subjectChangeItem({
  step,
  title,
  base,
}: {
  step: AutomationRunStep;
  title: string;
  base: { kind: "step"; actionPath: string };
}): ExplanationItem {
  const recorded = isRecord(step.resultPayload) ? step.resultPayload.subject : undefined;
  const change = isRecord(recorded) ? recorded : {};
  const before = normaliseRunSubject(change.before);
  const after = normaliseRunSubject(change.after);
  const source = typeof change.source === "string" ? ` from ${change.source}` : "";
  return {
    ...base,
    tone: after.systems.length === 0 ? "warn" : "ok",
    title: `${title} changed this run's system`,
    detail: `Before: ${describeSubject(before)}. After: ${describeSubject(after)}${source}.`,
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
}): ExplanationItem | undefined {
  const recorded = isRecord(step.resultPayload) ? step.resultPayload.find : undefined;
  const parsed = FindArtifactStepResultSchema.safeParse(recorded);
  if (!parsed.success) return undefined;
  const { search, match, boundTo } = parsed.data;
  const searched = `Searched ${search.state === "any" ? "open and closed" : search.state} ${search.type} artifacts of ${search.source}, ${search.keyDescription}.`;
  if (!match) {
    return {
      ...base,
      tone: "info",
      title: `${title} found nothing`,
      detail: `${searched} Nothing matched, so ${boundTo} is empty.`,
      suggestion:
        "Branch on it with a choose step, e.g. when {{ " + boundTo + " }} is set, so the run handles the not-found case.",
    };
  }
  const from = search.source === "this automation" ? "" : ` of automation ${match.automationId}`;
  return {
    ...base,
    tone: "ok",
    title: `${title} found an artifact`,
    detail: `${searched} Matched the newest one${from}: produced by run ${match.runId}${match.key ? ` with key ${match.key}` : ""} at ${match.createdAt}${match.closed ? " (closed)" : ""}. It is readable as ${boundTo}.`,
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
}): ExplanationItem | undefined {
  const recorded = isRecord(step.resultPayload) ? step.resultPayload.close : undefined;
  const parsed = CloseArtifactStepResultSchema.safeParse(recorded);
  if (!parsed.success) return undefined;
  return parsed.data.closed
    ? {
        ...base,
        tone: "ok",
        title: `${title} closed artifact ${parsed.data.artifactId ?? ""}`.trim(),
        detail: "Later find_artifact steps looking for open artifacts no longer match it.",
      }
    : {
        ...base,
        tone: "info",
        title: `${title} closed nothing`,
        detail: parsed.data.reason ?? "There was nothing to close.",
      };
}

function skipReason(message: string | undefined): string {
  if (message === "disabled") return "The step is switched off in the automation.";
  return message ?? "An earlier step or condition made this one unnecessary.";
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
}): ExplanationItem {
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
            label: "the time the step checked the condition",
          },
          healthNote: describeHealthSource({ source: "step-record", subject: "run" }),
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
            label: "the time the step started (recorded just before the check)",
          },
          healthNote: args.state
            ? describeHealthSource({ source: args.state.source, subject: "run" })
            : undefined,
        });
  }
  const notes = [
    "A condition step did not hold, so the rest of the steps were not run. This is not an error.",
  ];
  if (recorded) {
    notes.push("The values below are the ones the step read when it checked the condition.");
    if (recorded.traceMismatch) {
      notes.push(
        "Recording what the step read did not reproduce its verdict, so these values may be incomplete.",
      );
    }
    if (recorded.omitted?.length) {
      notes.push(`Too large to record: ${recorded.omitted.join(", ")}.`);
    }
    if (explanation?.passed === true) {
      notes.push(
        "Re-checked against the recorded values the condition holds, so a value it depended on was probably redacted (a secret-looking name) or left out.",
      );
    }
  }
  const clauses = explanation?.clauses;
  return {
    ...base,
    tone: "warn",
    title: `${title} stopped the run on purpose`,
    detail: notes.join(" "),
    suggestion:
      "If it should have continued, compare the actual values below with what the condition expects.",
    clauses,
  };
}

/**
 * How an outcome trigger fired, from what the outcome gate recorded in the
 * payload: the target dimensions that matched the member, the instance, and
 * for first / all how many targeted instances held. Target -> Outcome edge ->
 * Behaviour, like `checkEvent`.
 */
export function explainOutcomeFiring({
  trigger,
  payload,
}: {
  trigger: Trigger;
  payload: Record<string, unknown>;
}): ExplanationItem[] {
  const items: ExplanationItem[] = [];
  const behavior = trigger.behavior ?? "each";
  const target = isRecord(payload.target) ? payload.target : undefined;
  const matchedBy = Array.isArray(target?.matchedBy)
    ? target.matchedBy.filter((d): d is string => typeof d === "string")
    : [];
  const entity = isRecord(payload.entity) ? payload.entity : undefined;
  const members = isRecord(payload.members) ? payload.members : undefined;
  const membership = isRecord(payload.membershipChange)
    ? payload.membershipChange
    : undefined;

  items.push({
    kind: "trigger",
    tone: "info",
    title: entity
      ? `Target: ${String(entity.id)} was in the target`
      : membership
        ? `Target: re-evaluated after a ${String(membership.dimension)} membership change`
        : "Target: the whole target was evaluated",
    detail:
      matchedBy.length > 0
        ? `It matched by ${matchedBy.join(", ")}. Membership is checked as the automation's run-as account.`
        : "Membership is checked as the automation's run-as account.",
  });
  if (entity) {
    items.push({
      kind: "trigger",
      tone: "ok",
      title: "Outcome edge: the outcome started to hold (or the event matched)",
    });
  }
  if (behavior === "each") {
    items.push({ kind: "trigger", tone: "ok", title: "Behaviour each: fired for this member" });
  } else {
    const holding = typeof members?.holding === "number" ? members.holding : undefined;
    const total = typeof members?.total === "number" ? members.total : undefined;
    items.push({
      kind: "trigger",
      tone: "ok",
      title:
        holding !== undefined && total !== undefined
          ? `Behaviour ${behavior}: ${holding} of ${total} targeted instances held`
          : `Behaviour ${behavior}: met`,
      detail: `It fires once per period; it re-arms when behaviour ${behavior} stops being met.`,
    });
  }
  return items;
}
