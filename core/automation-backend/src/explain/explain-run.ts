import type { FilterRegistry } from "@checkstack/template-engine";
import type {
  Action,
  AutomationDefinition,
  AutomationRun,
  AutomationRunStep,
  ExplanationItem,
  RunExplanation,
  Trigger,
} from "@checkstack/automation-common";
import { buildInitialScope } from "../dispatch/scope";
import { explainFilter } from "./explain-filter";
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

function findGuardCondition({
  definition,
  step,
}: {
  definition: AutomationDefinition;
  step: AutomationRunStep;
}): string | undefined {
  const visit = (actions: readonly Action[]): string | undefined => {
    for (const action of actions) {
      const record = action as Record<string, unknown>;
      if (
        "condition" in record &&
        typeof record.condition === "string" &&
        action.id !== undefined &&
        action.id === step.actionId
      ) {
        return record.condition;
      }
    }
    const top = /^actions\[(\d+)\]$/.exec(step.actionPath);
    if (top) {
      const candidate = actions[Number(top[1])] as
        | Record<string, unknown>
        | undefined;
      if (candidate && typeof candidate.condition === "string") {
        return candidate.condition;
      }
    }
    return undefined;
  };
  return visit(definition.actions);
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
    detail: `The trigger fired at ${run.startedAt.toISOString()}. Its data is available to every step as trigger.payload.`,
  });

  const scope = buildInitialScope({
    triggerId: run.triggerId,
    triggerEventId: run.triggerEventId,
    payload: run.triggerPayload,
    startedAt: run.startedAt,
  });

  if (trigger?.filter) {
    const result = explainFilter({ filter: trigger.filter, scope, filters });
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
      return `The run finished successfully (${steps.filter((s) => s.status === "success").length} of ${steps.length} steps ran).`;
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
  const fullScope = { ...scope, artifacts: args.artifacts };
  const clauses = condition
    ? explainFilter({ filter: condition, scope: fullScope, filters: args.filters }).clauses
    : undefined;
  return {
    ...base,
    tone: "warn",
    title: `${title} stopped the run on purpose`,
    detail:
      "A condition step did not hold, so the rest of the steps were not run. This is not an error.",
    suggestion:
      "If it should have continued, compare the actual values below with what the condition expects.",
    clauses,
  };
}
