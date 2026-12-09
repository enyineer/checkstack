import type { FilterRegistry } from "@checkstack/template-engine";
import { extractErrorMessage } from "@checkstack/common";
import type {
  AutomationDefinition,
  EventCheckResult,
  ExplanationItem,
  Trigger,
} from "@checkstack/automation-common";
import { evaluateCondition } from "../dispatch/condition";
import { buildInitialScope } from "../dispatch/scope";
import { deriveTriggerId } from "../dispatch/trigger-subscriber";
import type { RegisteredTrigger } from "../action-types";
import { explainFilter } from "./explain-filter";

export interface CheckEventArgs {
  definition: AutomationDefinition;
  /** Only this trigger id, or every trigger. */
  triggerId?: string;
  payload: Record<string, unknown>;
  source: EventCheckResult["source"];
  eventAt?: Date;
  filters: FilterRegistry;
  getTrigger: (event: string) => RegisteredTrigger | undefined;
}

/**
 * Check one event payload against an automation's triggers and pre-run
 * conditions, the way dispatch would, and say in plain words why it would or
 * would not start a run. Mirrors `maybeStartRun`: the trigger's structured
 * config gate, then its filter; then the automation's conditions. Dwell
 * (`for`) and window gates depend on history, so they are named but not
 * evaluated.
 */
export function checkEvent(args: CheckEventArgs): EventCheckResult {
  const triggers = args.definition.triggers.filter(
    (t) => args.triggerId === undefined || (t.id ?? deriveTriggerId(t)) === args.triggerId,
  );

  const results = triggers.map((trigger) => checkTrigger({ trigger, args }));
  const conditions = checkConditions({ args, triggers });
  const anyMatched = results.some((r) => r.matched);
  const conditionsHold = conditions.every((c) => c.tone !== "error");

  let headline: string;
  if (triggers.length === 0) {
    headline = "The automation has no matching trigger to check.";
  } else if (anyMatched) {
    headline = conditionsHold
      ? "This event would start the automation."
      : "A trigger accepts this event, but a condition stops the run before it starts.";
  } else {
    headline = "This event would not start the automation: no trigger accepts it.";
  }

  return {
    source: args.source,
    eventAt: args.eventAt,
    payload: args.payload,
    headline,
    wouldFire: anyMatched && conditionsHold,
    triggers: results,
    conditions,
  };
}

function scopeFor({
  trigger,
  args,
}: {
  trigger: Trigger;
  args: CheckEventArgs;
}): Record<string, unknown> {
  return buildInitialScope({
    triggerId: trigger.id ?? deriveTriggerId(trigger),
    triggerEventId: trigger.event,
    payload: args.payload,
    startedAt: new Date(),
  });
}

function checkTrigger({
  trigger,
  args,
}: {
  trigger: Trigger;
  args: CheckEventArgs;
}): EventCheckResult["triggers"][number] {
  const triggerId = trigger.id ?? deriveTriggerId(trigger);
  const items: ExplanationItem[] = [];
  const registered = args.getTrigger(trigger.event);
  let matched = true;

  if (registered?.evaluateConfig) {
    let pass = false;
    let error: string | undefined;
    try {
      pass = registered.evaluateConfig(args.payload, trigger.config);
    } catch (error_) {
      error = extractErrorMessage(error_);
    }
    if (pass) {
      items.push({ kind: "trigger", tone: "ok", title: "The trigger's own settings accept this event" });
    } else {
      matched = false;
      items.push({
        kind: "trigger",
        tone: "error",
        title: "The trigger's own settings reject this event",
        detail:
          error ??
          `This trigger only fires when its configured threshold or condition is met (${JSON.stringify(trigger.config ?? {})}).`,
        suggestion: "Check the trigger's settings against the event's values.",
      });
    }
  }

  if (trigger.filter) {
    const result = explainFilter({
      filter: trigger.filter,
      scope: scopeFor({ trigger, args }),
      filters: args.filters,
    });
    if (result.passed === true) {
      items.push({ kind: "filter", tone: "ok", title: "The filter matches", clauses: result.clauses });
    } else {
      matched = false;
      items.push({
        kind: "filter",
        tone: "error",
        title:
          result.passed === undefined
            ? "The filter could not be evaluated"
            : "The filter does not match",
        detail:
          result.error ??
          "Every part joined by && must hold. The parts that do not are marked below with the value the event actually had.",
        suggestion:
          "Change the filter, or check the event's real values on a run page (Run now shows a sample).",
        clauses: result.clauses,
      });
    }
  } else {
    items.push({ kind: "filter", tone: "info", title: "No filter: every event of this type matches" });
  }

  if (trigger.for) {
    items.push({
      kind: "trigger",
      tone: "info",
      title: `Waits ${String(trigger.for)} before firing`,
      detail: "The condition must still hold after the wait. This check does not simulate time.",
    });
  }
  if (trigger.window) {
    items.push({
      kind: "trigger",
      tone: "info",
      title: "Has a count window",
      detail: `It fires only after ${trigger.window.count} matches within ${trigger.window.minutes} minutes. This check does not count history.`,
    });
  }

  return { triggerId, event: trigger.event, matched, items };
}

function checkConditions({
  args,
  triggers,
}: {
  args: CheckEventArgs;
  triggers: readonly Trigger[];
}): ExplanationItem[] {
  const first = triggers[0];
  if (!first) return [];
  const scope = scopeFor({ trigger: first, args });
  return args.definition.conditions.map((condition, index) => {
    const label = `Condition ${index + 1}`;
    if (typeof condition === "string") {
      const result = explainFilter({ filter: condition, scope, filters: args.filters });
      return {
        kind: "condition" as const,
        tone: result.passed === true ? ("ok" as const) : ("error" as const),
        title: result.passed === true ? `${label} holds` : `${label} does not hold`,
        detail: result.error,
        clauses: result.clauses,
      };
    }
    try {
      const passed = evaluateCondition(condition, scope, args.filters);
      return {
        kind: "condition" as const,
        tone: passed ? ("ok" as const) : ("error" as const),
        title: passed ? `${label} holds` : `${label} does not hold`,
        detail: passed ? undefined : "A structured condition (all / any / numeric / time / state) is false for this event.",
      };
    } catch (error) {
      return {
        kind: "condition" as const,
        tone: "error" as const,
        title: `${label} could not be evaluated`,
        detail: extractErrorMessage(error),
      };
    }
  });
}
