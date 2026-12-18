import type { FilterRegistry } from "@checkstack/template-engine";
import { countLabel, extractErrorMessage } from "@checkstack/common";
import type {
  AutomationDefinition,
  EventCheckResult,
  ExplanationItem,
  Trigger,
} from "@checkstack/automation-common";
import { buildInitialScope } from "../dispatch/scope";
import { resolveRunSubject } from "../dispatch/run-subject";
import { deriveTriggerId } from "../dispatch/trigger-subscriber";
import type { RegisteredTrigger } from "@checkstack/automation-backend-api";
import { explainFilter } from "./explain-filter";
import {
  describeHealthSource,
  explainCondition,
  type ExplainClock,
} from "./explain-condition";
import type { ExplainStateScope } from "./explain-state";
import type { OutcomeTriggerExplanation } from "./outcome-explain";

export interface CheckEventArgs {
  definition: AutomationDefinition;
  /** Only this trigger id, or every trigger. */
  triggerId?: string;
  payload: Record<string, unknown>;
  source: EventCheckResult["source"];
  eventAt?: Date;
  filters: FilterRegistry;
  getTrigger: (event: string) => RegisteredTrigger | undefined;
  /**
   * Health to evaluate against, read the way dispatch reads it. Only its
   * `health` is used: pre-run gates never see step outputs.
   */
  state?: ExplainStateScope;
  /**
   * Outcome triggers, by trigger id: the outcome gate explained step by step
   * (target -> outcome edge -> behaviour), computed by the caller with the
   * async reads (`explainOutcomeTrigger`). It replaces the config gate.
   */
  outcomeChecks?: ReadonlyMap<string, OutcomeTriggerExplanation>;
}

/**
 * Check one event payload against an automation's triggers and pre-run
 * conditions, the way dispatch would, and say in plain words why it would or
 * would not start a run. Mirrors `maybeStartRun`: the trigger's structured
 * config gate, then its filter; then the automation's conditions. Dwell
 * (`for`) and window gates depend on history, so they are named but not
 * evaluated.
 */
export async function checkEvent(
  args: CheckEventArgs,
): Promise<EventCheckResult> {
  const triggers = args.definition.triggers.filter(
    (t) => args.triggerId === undefined || (t.id ?? deriveTriggerId(t)) === args.triggerId,
  );

  const results = await Promise.all(
    triggers.map((trigger) => checkTrigger({ trigger, args })),
  );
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
  const scope = buildInitialScope({
    triggerId: trigger.id ?? deriveTriggerId(trigger),
    triggerEventId: trigger.event,
    payload: args.payload,
    startedAt: new Date(),
    subject: resolveRunSubject({
      trigger: args.getTrigger(trigger.event),
      payload: args.payload,
    }),
  });
  // Pre-run gates read live health and outcome-condition snapshots only.
  const health = args.state?.values.health;
  const outcomes = args.state?.values.outcomes;
  return {
    ...scope,
    ...(health === undefined ? {} : { health }),
    ...(outcomes === undefined ? {} : { outcomes }),
  };
}

async function checkTrigger({
  trigger,
  args,
}: {
  trigger: Trigger;
  args: CheckEventArgs;
}): Promise<EventCheckResult["triggers"][number]> {
  const triggerId = trigger.id ?? deriveTriggerId(trigger);
  const items: ExplanationItem[] = [];
  const registered = args.getTrigger(trigger.event);
  let matched = true;
  const outcomeCheck = args.outcomeChecks?.get(triggerId);

  if (outcomeCheck) {
    // Target -> outcome edge -> behaviour, then the filter below.
    items.push(...outcomeCheck.items);
    matched = outcomeCheck.matched;
  } else if (registered?.evaluateConfig) {
    let pass = false;
    let error: string | undefined;
    try {
      pass = await registered.evaluateConfig({
        payload: args.payload,
        config: trigger.config,
      });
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
      detail: `It fires only after ${countLabel({ count: trigger.window.count, singular: "match", plural: "matches" })} within ${trigger.window.minutes} minutes. This check does not count history.`,
    });
  }

  return {
    triggerId,
    event: trigger.event,
    matched,
    items,
    ...(outcomeCheck ? { outcome: outcomeCheck.outcome } : {}),
  };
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
  // Dispatch evaluates a `time` condition at the moment it handles the event:
  // for a recorded event that is when it happened, otherwise now.
  const clock: ExplainClock =
    args.eventAt && (args.source === "last-run" || args.source === "run")
      ? { now: args.eventAt, label: "the time the event happened" }
      : { now: new Date(), label: "the current time" };
  return args.definition.conditions.map((condition, index) => {
    const label = `Condition ${index + 1}`;
    const result = explainCondition({
      condition,
      scope,
      filters: args.filters,
      clock,
      healthNote: args.state
        ? describeHealthSource({ source: args.state.source, subject: "check" })
        : undefined,
    });
    if (result.passed === undefined) {
      return {
        kind: "condition" as const,
        tone: "error" as const,
        title: `${label} could not be evaluated`,
        detail: result.error,
        clauses: result.clauses,
      };
    }
    return {
      kind: "condition" as const,
      tone: result.passed ? ("ok" as const) : ("error" as const),
      title: result.passed ? `${label} holds` : `${label} does not hold`,
      detail: result.passed
        ? undefined
        : "The parts that do not hold are marked below with the value they actually had.",
      clauses: result.clauses,
    };
  });
}
