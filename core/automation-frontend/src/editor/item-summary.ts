/**
 * Pure summary-string derivation for the collapsed item cards (actions,
 * triggers, conditions) in the visual editor. Each helper turns a piece of
 * the definition into a single compact line shown under the card title in
 * its collapsed Home-Assistant-style summary row.
 *
 * Kept free of any React / `@checkstack/ui` imports so the logic is
 * unit-testable under bun (the UI barrel drags Monaco's vscode-only modules,
 * which break bun's test runner).
 */
import type {
  ActionInput,
  ChooseInput,
  ConditionInput,
  DelayInput,
  ParallelInput,
  ProviderAction,
  RepeatInput,
  SequenceInput,
  SetSubjectInput,
  FindArtifactInput,
  CloseArtifactInput,
  StopInput,
  Trigger,
  VariablesInput,
  WaitForTriggerInput,
  WaitUntilInput,
} from "@checkstack/automation-common";
import { actionKindOf } from "./action-helpers";
import { kindOf } from "./condition-kind";
import {
  summarizeOutcomeCondition,
  summarizeOutcomeTrigger,
  type SubjectCardinality,
  type TargetNameLookup,
} from "./outcomes.logic";
import type { OutcomeCondition } from "@checkstack/automation-common";
import { formatDuration, countLabel } from "@checkstack/common";

/** Collapse internal whitespace and clip to `max` chars with an ellipsis. */
function clip(text: string, max = 80): string {
  const normalized = text.replaceAll(/\s+/g, " ").trim();
  if (normalized.length <= max) return normalized;
  return `${normalized.slice(0, max - 1)}…`;
}

/** Local (post-dot) name of a fully-qualified id, e.g. `plugin.foo` -> `foo`. */
function localName(qualified: string): string {
  return qualified.includes(".")
    ? qualified.slice(qualified.lastIndexOf(".") + 1)
    : qualified;
}

/**
 * One-line summary for a trigger's collapsed card: the trigger id plus a hint
 * of the gating filter / dwell window when set. Never the event id (it is
 * plugin-defined; the title carries its display name). Returns `undefined`
 * when there is nothing meaningful to show beyond the title.
 *
 * An outcome trigger (its registry entry is an outcome, or it carries a
 * target) reads as a sentence: "When group payments -> System becomes
 * unhealthy · every time".
 */
export function summarizeTrigger(
  trigger: Trigger,
  {
    outcomeLabel,
    names,
  }: {
    outcomeLabel?: string;
    /** Display names of target ids (shared lookup), for "group Payments". */
    names?: TargetNameLookup;
  } = {},
): string | undefined {
  if (outcomeLabel !== undefined || trigger.target !== undefined) {
    return clip(
      summarizeOutcomeTrigger({ trigger, label: outcomeLabel ?? "this trigger", names }),
      120,
    );
  }
  const parts: string[] = [];
  // The id is what `choose` branches test (`trigger.id == 'opened'`), so show
  // it up front - otherwise that string has no visible anchor in the editor.
  if (trigger.id) parts.push(`named "${trigger.id}"`);
  // The event id (`automation.interval`) is plugin-defined and never shown:
  // the card title already carries the event's display name.
  if (trigger.filter) parts.push("with a condition");
  if (trigger.for) parts.push("after a wait");
  if (trigger.window) {
    const rate = `${countLabel({ count: trigger.window.count, singular: "time" })} within ${trigger.window.minutes} min`;
    parts.push(trigger.window.partitionBy ? `${rate}, counted per value` : rate);
  }
  if (parts.length === 0) return undefined;
  return clip(parts.join(" · "));
}

/** First few stops of a human time string for a duration-ish value. */
function summarizeDelay(value: DelayInput): string {
  if ("template" in value.delay) {
    return value.delay.template
      ? `delay ${value.delay.template}`
      : "delay (template)";
  }
  return `delay ${formatDuration({ ms: value.delay.seconds * 1000, style: "compact" })}`;
}

function summarizeStop(value: StopInput): string {
  const reason = value.stop.reason ? `: ${value.stop.reason}` : "";
  return `${value.stop.error ? "fail run" : "stop run"}${reason}`;
}

function summarizeVariables(value: VariablesInput): string {
  const keys = Object.keys(value.variables);
  if (keys.length === 0) return "no variables";
  return `set ${keys.join(", ")}`;
}

function summarizeChoose(value: ChooseInput): string {
  const branches = value.choose.length;
  const elseHint = value.else && value.else.length > 0 ? " + else" : "";
  return `${branches} branch${branches === 1 ? "" : "es"}${elseHint}`;
}

function summarizeParallel(value: ParallelInput): string {
  const n = value.parallel.length;
  return `${n} branch${n === 1 ? "" : "es"}`;
}

function summarizeSequence(value: SequenceInput): string {
  const n = value.sequence.length;
  return `${n} step${n === 1 ? "" : "s"}`;
}

function summarizeRepeat(value: RepeatInput): string {
  const mode = value.repeat;
  if ("count" in mode) return `count ${mode.count}`;
  if ("for_each" in mode) return `for each ${mode.for_each || "…"}`;
  if ("while" in mode) return `while ${mode.while || "…"}`;
  return `until ${mode.until || "…"}`;
}

function summarizeWaitForTrigger(value: WaitForTriggerInput): string {
  const event = value.wait_for_trigger.event || "any event";
  return `wait for ${event}`;
}

/**
 * `text` without a leading `{{` / trailing `}}` and the whitespace next to
 * them: `text.replaceAll(/^\{\{\s*|\s*\}\}$/g, "")` without the regex, whose
 * `\s*\}\}$` branch rescans every whitespace run quadratically.
 */
export function unwrapTemplate(text: string): string {
  let inner = text;
  if (inner.startsWith("{{")) inner = inner.slice(2).trimStart();
  if (inner.endsWith("}}")) inner = inner.slice(0, -2).trimEnd();
  return inner;
}

/** "this run's system ← artifacts.open_incident.incident" / "add 2 systems". */
function summarizeSetSubject(value: SetSubjectInput): string {
  const { from, systems, mode } = value.set_subject;
  const verb = mode === "add" ? "add to this run's systems" : "this run's system";
  if (from) return `${verb} ← ${unwrapTemplate(from)}`;
  const count = systems?.length ?? 0;
  return `${verb} ← ${count} ${count === 1 ? "system" : "systems"}`;
}

/** "open integration-jira.issue for this run's system" / "… from any automation". */
function summarizeFindArtifact(value: FindArtifactInput): string {
  const { type, from, key, state } = value.find_artifact;
  const what = `${state === "any" ? "" : `${state ?? "open"} `}${type || "artifact"}`;
  const about =
    key === undefined
      ? ""
      : key.trim() === "subject"
        ? " for this run's system"
        : ` for ${unwrapTemplate(key)}`;
  const source =
    from === "any_automation"
      ? " from any automation"
      : from && from !== "this_automation"
        ? ` from automation ${from}`
        : "";
  return `${what}${about}${source}`;
}

/** "close artifacts.open_issue.issue". */
function summarizeCloseArtifact(value: CloseArtifactInput): string {
  const ref = unwrapTemplate(value.close_artifact.artifact);
  return ref ? `close ${ref}` : "close …";
}

function summarizeWaitUntil(value: WaitUntilInput): string {
  return `wait until ${summarizeCondition(value.wait_until.condition)}`;
}

/**
 * One-line summary for an action's collapsed card. Provider actions surface
 * the local action name; structural kinds surface a compact shape hint
 * (branch / step counts, repeat mode, delay length, …). Returns `undefined`
 * when nothing beyond the kind label is meaningful.
 */
export function summarizeAction(action: ActionInput): string | undefined {
  const kind = actionKindOf(action);
  switch (kind) {
    case "action": {
      const provider = action as ProviderAction;
      if (!provider.action) return undefined;
      return clip(localName(provider.action));
    }
    case "choose": {
      return clip(summarizeChoose(action as ChooseInput));
    }
    case "parallel": {
      return clip(summarizeParallel(action as ParallelInput));
    }
    case "sequence": {
      return clip(summarizeSequence(action as SequenceInput));
    }
    case "repeat": {
      return clip(summarizeRepeat(action as RepeatInput));
    }
    case "delay": {
      return clip(summarizeDelay(action as DelayInput));
    }
    case "stop": {
      return clip(summarizeStop(action as StopInput));
    }
    case "variables": {
      return clip(summarizeVariables(action as VariablesInput));
    }
    case "wait_for_trigger": {
      return clip(summarizeWaitForTrigger(action as WaitForTriggerInput));
    }
    case "wait_until": {
      return clip(summarizeWaitUntil(action as WaitUntilInput));
    }
    case "set_subject": {
      return clip(summarizeSetSubject(action as SetSubjectInput));
    }
    case "find_artifact": {
      return clip(summarizeFindArtifact(action as FindArtifactInput));
    }
    case "close_artifact": {
      return clip(summarizeCloseArtifact(action as CloseArtifactInput));
    }
    case "condition": {
      return undefined;
    }
  }
}

/**
 * One-line summary for a condition's collapsed card. Expressions show their
 * (clipped) source; structured kinds show a readable shape; combinators show
 * a child count. Always returns a non-empty string (a bare empty expression
 * reads as "empty expression").
 */
export function summarizeCondition(
  condition: ConditionInput,
  {
    outcomeLabel,
    names,
    subjectCardinality,
  }: {
    /** Condition label of an outcome id ("System is in maintenance"). */
    outcomeLabel?: (outcomeId: string) => string | undefined;
    /** Display names of target ids (shared lookup). */
    names?: TargetNameLookup;
    /** Whether runs are about one system or several ("any of this run's systems"). */
    subjectCardinality?: SubjectCardinality;
  } = {},
): string {
  const kind = kindOf(condition);
  switch (kind) {
    case "expr": {
      const expr = typeof condition === "string" ? condition.trim() : "";
      return expr ? clip(expr) : "empty expression";
    }
    case "and": {
      const n = (condition as { and: ConditionInput[] }).and.length;
      return `all of ${n}`;
    }
    case "or": {
      const n = (condition as { or: ConditionInput[] }).or.length;
      return `any of ${n}`;
    }
    case "not": {
      return "not (…)";
    }
    case "numeric_state": {
      const ns = (condition as { numeric_state: { value: string | number; above?: number; below?: number } })
        .numeric_state;
      const bounds: string[] = [];
      if (ns.above !== undefined) bounds.push(`> ${ns.above}`);
      if (ns.below !== undefined) bounds.push(`< ${ns.below}`);
      return clip(`${ns.value} ${bounds.join(" and ")}`.trim());
    }
    case "time": {
      const t = (condition as { time: { after?: string; before?: string } })
        .time;
      const range = [t.after, t.before].filter(Boolean).join(" – ");
      return range ? `time ${range}` : "time of day";
    }
    case "state": {
      const s = (condition as { state: { entity: string; status: string } })
        .state;
      return clip(`${s.entity || "system"} is ${s.status}`);
    }
    case "outcome": {
      const outcome = condition as OutcomeCondition;
      return clip(
        summarizeOutcomeCondition({
          condition: outcome,
          label: outcomeLabel?.(outcome.outcome.id),
          names,
          provision: subjectCardinality,
        }),
        120,
      );
    }
  }
}

/**
 * Collapsed-card summary for a PRODUCING step: append where its output is
 * referenced (`→ artifacts.open_incident`), so the `artifacts.<id>` an
 * operator types elsewhere is visibly tied to this card. Non-producers and
 * steps without an id keep their summary unchanged.
 */
export function withArtifactReference({
  summary,
  id,
  produces,
}: {
  summary: string | undefined;
  id: string | undefined;
  produces: string | undefined;
}): string | undefined {
  if (!produces || !id) return summary;
  // Plain words; the `artifacts.<id>` path an author types elsewhere is shown
  // in the step's expanded view, not in the one-line summary.
  const ref = `saves its result as "${id}"`;
  return summary ? `${summary}, ${ref}` : `Saves its result as "${id}"`;
}
