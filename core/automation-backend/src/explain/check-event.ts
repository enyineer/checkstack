import type { EventCheckDraft, EventCheckTriggerDraft, ItemDraft } from "./draft";
import type { FilterRegistry } from "@checkstack/template-engine";
import { countLabel, extractErrorMessage } from "@checkstack/common";
import type {
  AutomationDefinition,
  EventCheckResult,
  Trigger,
} from "@checkstack/automation-common";
import { buildInitialScope } from "../dispatch/scope";
import { triggerReadRequirements } from "../dispatch/run-as";
import { resolveRunSubject } from "../dispatch/run-subject";
import { deriveTriggerId } from "../dispatch/trigger-subscriber";
import type { RegisteredTrigger } from "@checkstack/automation-backend-api";
import { shortError } from "../run-problem";
import { explainFilter } from "./explain-filter";
import type { ReaderName } from "./reader-names";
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
  /** Names of the systems a condition mentions, as the reader may see them. */
  names?: ReaderName;
  /**
   * Outcome triggers, by trigger id: the outcome gate explained step by step
   * (target -> outcome edge -> behavior), computed by the caller with the
   * async reads (`explainOutcomeTrigger`). It replaces the config gate.
   */
  outcomeChecks?: ReadonlyMap<string, OutcomeTriggerExplanation>;
  /**
   * Why the automation's service account would not receive this event, by
   * trigger id (see `eventReadProblems`). Absent or empty: it would.
   */
  readProblems?: ReadonlyMap<string, readonly string[]>;
  /**
   * What the service account sees of the event, by trigger id
   * (`visiblePayload`), when that can differ from `payload`: the filter and the
   * conditions of a run only ever get this.
   */
  visiblePayloads?: ReadonlyMap<string, Record<string, unknown>>;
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
): Promise<EventCheckDraft> {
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
    headline = "This automation has no trigger to check.";
  } else if (anyMatched) {
    headline = conditionsHold
      ? "This event would start the automation."
      : "A trigger matches this event, but a condition keeps the run from starting.";
  } else {
    headline = "This event would not start the automation: no trigger matches it.";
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
  const triggerId = trigger.id ?? deriveTriggerId(trigger);
  const payload = args.visiblePayloads?.get(triggerId) ?? args.payload;
  const scope = buildInitialScope({
    triggerId,
    triggerEventId: trigger.event,
    payload,
    startedAt: new Date(),
    subject: resolveRunSubject({
      trigger: args.getTrigger(trigger.event),
      payload,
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

/** Whether receiving an event of this trigger depends on what it is about. */
function namesGuardedObjects({
  registered,
  args,
}: {
  registered: RegisteredTrigger | undefined;
  args: CheckEventArgs;
}): boolean {
  return (
    registered?.reads !== undefined ||
    registered?.entityKind !== undefined ||
    triggerReadRequirements({ trigger: registered, payload: args.payload }).length > 0
  );
}

async function checkTrigger({
  trigger,
  args,
}: {
  trigger: Trigger;
  args: CheckEventArgs;
}): Promise<EventCheckTriggerDraft> {
  const triggerId = trigger.id ?? deriveTriggerId(trigger);
  const items: ItemDraft[] = [];
  const registered = args.getTrigger(trigger.event);
  let matched = true;
  const outcomeCheck = args.outcomeChecks?.get(triggerId);

  if (outcomeCheck) {
    // Target -> outcome edge -> behavior, then the filter below.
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
      items.push({ kind: "trigger", tone: "ok", title: "The event fits the trigger's settings" });
    } else {
      matched = false;
      items.push({
        kind: "trigger",
        tone: "error",
        title: "The event does not fit the trigger's settings",
        detail:
          error === undefined
            ? "The trigger only starts a run when the limits you set in it are met."
            : shortError(error),
        error,
        suggestion: "Compare the trigger's settings with the values of the event.",
      });
    }
  }

  const readProblems = args.readProblems?.get(triggerId) ?? [];
  if (readProblems.length > 0) {
    matched = false;
    items.push({
      kind: "trigger",
      tone: "error",
      title: "The service account may not read this event",
      detail: readProblems.join(" "),
      suggestion:
        "Give the service account a team role or the access rule, or pick another one under Run as.",
    });
  }

  if (args.source === "sample" && namesGuardedObjects({ registered, args })) {
    items.push({
      kind: "trigger",
      tone: "info",
      title: "Access to the objects of the event was not checked",
      detail:
        "This is a sample event with made-up ids. A real event starts a run only when the service account may read what it is about.",
    });
  }

  if (trigger.filter) {
    const result = explainFilter({
      filter: trigger.filter,
      scope: scopeFor({ trigger, args }),
      filters: args.filters,
      names: args.names,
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
            ? "The filter could not be checked"
            : "The filter does not match",
        detail:
          result.error === undefined
            ? "All parts must be met. Below you see what the event had."
            : shortError(result.error),
        error: result.error,
        suggestion: "Change the filter if this event should start a run.",
        clauses: result.clauses,
      });
    }
  } else {
    items.push({ kind: "filter", tone: "info", title: "No filter: every event of this kind matches" });
  }

  if (trigger.for) {
    items.push({
      kind: "trigger",
      tone: "info",
      title: "Waits before it starts a run",
      detail: "It must still be the case after the wait. This check does not wait.",
    });
  }
  if (trigger.window) {
    items.push({
      kind: "trigger",
      tone: "info",
      title: "Needs several events",
      detail: `It starts a run only after ${countLabel({ count: trigger.window.count, singular: "match", plural: "matches" })} within ${trigger.window.minutes} minutes. This check does not count earlier events.`,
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
}): ItemDraft[] {
  const first = triggers[0];
  if (!first) return [];
  const scope = scopeFor({ trigger: first, args });
  // Dispatch evaluates a `time` condition at the moment it handles the event:
  // for a recorded event that is when it happened, otherwise now.
  const clock: ExplainClock =
    args.eventAt && (args.source === "last-run" || args.source === "run")
      ? { now: args.eventAt }
      : { now: new Date() };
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
      names: args.names,
    });
    if (result.passed === undefined) {
      return {
        kind: "condition" as const,
        tone: "error" as const,
        title: `${label} could not be checked`,
        detail: result.error === undefined ? undefined : shortError(result.error),
        error: result.error,
        clauses: result.clauses,
      };
    }
    return {
      kind: "condition" as const,
      tone: result.passed ? ("ok" as const) : ("error" as const),
      title: result.passed ? `${label} is met` : `${label} is not met`,
      clauses: result.clauses,
    };
  });
}
