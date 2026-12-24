/**
 * What a card in the visual editor says under its title: one plain line about
 * what happens ("Waits 5 minutes", "Tries 2 paths"). Never an id, a template
 * or an expression: those belong into the open editor. Pure.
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
  OutcomeCondition,
} from "@checkstack/automation-common";
import { countLabel, formatDuration } from "@checkstack/common";
import { humanizeKey } from "@checkstack/ui";
import { actionKindOf } from "./action-helpers";
import { kindOf } from "./condition-kind";
import {
  OPERATOR_META,
  parseFilterExpression,
  type FilterCondition,
  type FilterLiteral,
} from "./filter-builder";
import {
  forPhrase,
  literalSystemIds,
  summarizeOutcomeCondition,
  summarizeOutcomeTrigger,
  type SubjectCardinality,
  type TargetNameLookup,
} from "./outcomes.logic";

/** Display names for the ids a definition stores. Every one may be unknown. */
export interface SummaryNames {
  /** Names of systems, groups, environments and teams (shared lookup). */
  targets?: TargetNameLookup;
  /** What an action does, from the registry ("Open a new incident"). */
  action?: (actionId: string) => string | undefined;
  /** A trigger's display name ("Incident resolved"). */
  trigger?: (eventId: string) => string | undefined;
  /** A result type's display name ("Jira issue"). */
  result?: (typeId: string) => string | undefined;
  /** Condition label of an outcome id ("System is in maintenance"). */
  outcome?: (outcomeId: string) => string | undefined;
  /** Whether runs are about one system or several. */
  subjectCardinality?: SubjectCardinality;
}

/** Collapse internal whitespace and clip to `max` chars with an ellipsis. */
function clip(text: string, max = 120): string {
  const normalized = text.replaceAll(/\s+/g, " ").trim();
  if (normalized.length <= max) return normalized;
  return `${normalized.slice(0, max - 1)}…`;
}

function capitalize(text: string): string {
  return text.length > 0 ? text[0]!.toUpperCase() + text.slice(1) : text;
}

/** Text somebody typed, with every `{{ ... }}` as an ellipsis. */
function withoutTemplates(text: string): string {
  return text.replaceAll(/\{\{[^{}]*\}\}/g, "…");
}

/**
 * What a trigger's card says: when it starts a run, beyond the event the title
 * names. An outcome trigger (its registry entry is an outcome, or it carries a
 * target) reads "When group Payments: System becomes unhealthy, every time".
 */
export function summarizeTrigger(
  trigger: Trigger,
  {
    outcomeLabel,
    names,
  }: {
    outcomeLabel?: string;
    names?: TargetNameLookup;
  } = {},
): string | undefined {
  if (outcomeLabel !== undefined || trigger.target !== undefined) {
    return clip(
      summarizeOutcomeTrigger({ trigger, label: outcomeLabel ?? "this happens", names }),
    );
  }
  const parts: string[] = [];
  if (trigger.filter) parts.push("only when its condition is met");
  if (trigger.for) parts.push(forPhrase(trigger.for));
  if (trigger.window) {
    parts.push(
      `after it happened ${countLabel({ count: trigger.window.count, singular: "time" })} within ${formatDuration({ ms: trigger.window.minutes * 60_000 })}`,
    );
  }
  return parts.length === 0 ? undefined : clip(capitalize(parts.join(", ")));
}

function summarizeDelay(value: DelayInput): string {
  if ("template" in value.delay) return "Waits for a time worked out during the run";
  return `Waits ${formatDuration({ ms: value.delay.seconds * 1000 })}`;
}

function summarizeStop(value: StopInput): string {
  const reason = value.stop.reason ? `: ${withoutTemplates(value.stop.reason)}` : "";
  return `${value.stop.error ? "Stops the run as failed" : "Stops the run"}${reason}`;
}

function summarizeVariables(value: VariablesInput): string {
  const count = Object.keys(value.variables).length;
  if (count === 0) return "No values yet";
  return `Keeps ${countLabel({ count, singular: "value" })} for later steps`;
}

function summarizeChoose(value: ChooseInput): string {
  const paths = `Tries ${countLabel({ count: value.choose.length, singular: "path" })}`;
  return value.else && value.else.length > 0
    ? `${paths}, and does something else when none fits`
    : paths;
}

function summarizeParallel(value: ParallelInput): string {
  return `Does ${countLabel({ count: value.parallel.length, singular: "step" })} at the same time`;
}

function summarizeSequence(value: SequenceInput): string {
  return `Does ${countLabel({ count: value.sequence.length, singular: "step" })} in order`;
}

function summarizeRepeat(value: RepeatInput): string {
  const mode = value.repeat;
  if ("count" in mode) {
    const count = Number(mode.count);
    return Number.isFinite(count)
      ? `Repeats ${countLabel({ count, singular: "time" })}`
      : "Repeats a number of times worked out during the run";
  }
  if ("for_each" in mode) return "Repeats for each entry of a list";
  return "while" in mode
    ? "Repeats while its condition is met"
    : "Repeats until its condition is met";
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

/** The names of `ids`, or how many systems they are when a name is unknown. */
function systemsPhrase({
  ids,
  names,
}: {
  ids: readonly string[];
  names: SummaryNames;
}): string {
  const known = ids.flatMap((id) => names.targets?.({ dimension: "systems", id }) ?? []);
  return known.length === ids.length && known.length > 0 && known.length <= 3
    ? new Intl.ListFormat("en").format(known)
    : countLabel({ count: ids.length, singular: "system" });
}

function summarizeSetSubject(value: SetSubjectInput, names: SummaryNames): string {
  const { from, systems, mode } = value.set_subject;
  const what = from
    ? "the system of an earlier step"
    : systemsPhrase({ ids: systems ?? [], names });
  if (!from && (systems?.length ?? 0) === 0) return "Pick the systems this is about";
  return mode === "add"
    ? `Makes the run also about ${what}`
    : `Makes the run about ${what}`;
}

function summarizeFindArtifact(value: FindArtifactInput, names: SummaryNames): string {
  const { type, from, key, state } = value.find_artifact;
  const label = names.result?.(type);
  const stateWord = state === "any" ? "" : `${state ?? "open"} `;
  const what = label
    ? `the newest ${stateWord}${label}`
    : `the newest ${stateWord}result`;
  const about =
    key === undefined
      ? ""
      : key.trim() === "subject"
        ? " of this run's system"
        : " of one system";
  const source =
    from === "any_automation"
      ? ", from any automation"
      : from && from !== "this_automation"
        ? ", from another automation"
        : "";
  return `Looks for ${what}${about}${source}`;
}

function summarizeCloseArtifact(value: CloseArtifactInput): string {
  return unwrapTemplate(value.close_artifact.artifact)
    ? "Marks the result of an earlier step as done"
    : "Pick the result to close";
}

function summarizeProvider(value: ProviderAction, names: SummaryNames): string | undefined {
  if (!value.action) return "Pick what this step does";
  const does = names.action?.(value.action)?.replace(/\.$/, "");
  const ids = literalSystemIds(value.config);
  if (ids.length === 0) return does;
  const systems = systemsPhrase({ ids, names });
  return does ? `${does}, for ${systems}` : `For ${systems}`;
}

/**
 * What an action's card says. `undefined` only when nothing is known beyond
 * the title (an action whose plugin is gone).
 */
export function summarizeAction(
  action: ActionInput,
  names: SummaryNames = {},
): string | undefined {
  const text = actionSentence(action, names);
  return text === undefined ? undefined : clip(text);
}

function actionSentence(action: ActionInput, names: SummaryNames): string | undefined {
  switch (actionKindOf(action)) {
    case "action": {
      return summarizeProvider(action as ProviderAction, names);
    }
    case "choose": {
      return summarizeChoose(action as ChooseInput);
    }
    case "parallel": {
      return summarizeParallel(action as ParallelInput);
    }
    case "sequence": {
      return summarizeSequence(action as SequenceInput);
    }
    case "repeat": {
      return summarizeRepeat(action as RepeatInput);
    }
    case "delay": {
      return summarizeDelay(action as DelayInput);
    }
    case "stop": {
      return summarizeStop(action as StopInput);
    }
    case "variables": {
      return summarizeVariables(action as VariablesInput);
    }
    case "wait_for_trigger": {
      const event = (action as WaitForTriggerInput).wait_for_trigger.event;
      const name = event ? names.trigger?.(event) : undefined;
      return name ? `Waits for: ${name}` : "Waits until something happens";
    }
    case "wait_until": {
      const { condition } = (action as WaitUntilInput).wait_until;
      return `Waits until: ${summarizeCondition(condition, names)}`;
    }
    case "set_subject": {
      return summarizeSetSubject(action as SetSubjectInput, names);
    }
    case "find_artifact": {
      return summarizeFindArtifact(action as FindArtifactInput, names);
    }
    case "close_artifact": {
      return summarizeCloseArtifact(action as CloseArtifactInput);
    }
    case "condition": {
      return `Goes on only when: ${summarizeCondition((action as { condition: ConditionInput }).condition, names)}`;
    }
  }
}

/** `trigger.payload.severity` -> "Severity"; `trigger.id` -> "Trigger". */
function fieldWords(path: string): string {
  const segments = path.match(/[\w-]+/g) ?? [];
  const last = segments.at(-1);
  if (!last) return "Value";
  if (last === "id" && segments.length > 1) return humanizeKey(segments.at(-2)!);
  return humanizeKey(last);
}

function literalWords(value: FilterLiteral | undefined): string {
  if (value === null || value === undefined) return "empty";
  if (typeof value === "boolean") return value ? "yes" : "no";
  return String(value).replaceAll("_", " ");
}

function rowSentence(row: FilterCondition): string {
  const field = fieldWords(row.field);
  const operator =
    row.operator === "equals"
      ? "is"
      : row.operator === "not_equals"
        ? "is not"
        : OPERATOR_META[row.operator].label;
  switch (OPERATOR_META[row.operator].arity) {
    case "none": {
      return `${field} ${operator}`;
    }
    case "single": {
      return `${field} ${operator} ${literalWords(row.value)}`;
    }
    case "multi": {
      return `${field} ${operator} ${(row.values ?? []).map((v) => literalWords(v)).join(", ")}`;
    }
  }
}

/** "Severity is high" inside a sentence; a word such as "URL" keeps its capitals. */
export function insideSentence(text: string): string {
  return /^[A-Z][^A-Z]/.test(text) ? text[0]!.toLowerCase() + text.slice(1) : text;
}

/** An expression in words, or that it is one when it cannot be put into words. */
function expressionSentence(source: string): string {
  if (source === "") return "Write the condition";
  const parsed = parseFilterExpression(source);
  if (!parsed.ok || parsed.model.conditions.length === 0) return "A condition you wrote yourself";
  const [first, ...rest] = parsed.model.conditions.map((row) => rowSentence(row));
  return [first, ...rest.map((row) => insideSentence(row))].join(` ${parsed.model.combinator} `);
}

/** What a condition's card says. Always a non-empty line. */
export function summarizeCondition(
  condition: ConditionInput,
  names: SummaryNames = {},
): string {
  return clip(conditionSentence(condition, names));
}

function conditionSentence(condition: ConditionInput, names: SummaryNames): string {
  switch (kindOf(condition)) {
    case "expr": {
      return expressionSentence(typeof condition === "string" ? unwrapTemplate(condition.trim()) : "");
    }
    case "and": {
      const count = (condition as { and: ConditionInput[] }).and.length;
      return `All of ${countLabel({ count, singular: "condition" })}`;
    }
    case "or": {
      const count = (condition as { or: ConditionInput[] }).or.length;
      return `Any of ${countLabel({ count, singular: "condition" })}`;
    }
    case "not": {
      return `Not: ${conditionSentence((condition as { not: ConditionInput }).not, names)}`;
    }
    case "numeric_state": {
      const { value, above, below } = (
        condition as { numeric_state: { value: string | number; above?: number; below?: number } }
      ).numeric_state;
      const bounds = [
        above === undefined ? undefined : `above ${above}`,
        below === undefined ? undefined : `below ${below}`,
      ].filter((bound) => bound !== undefined);
      const field = typeof value === "number" ? String(value) : fieldWords(unwrapTemplate(value));
      return bounds.length === 0
        ? "Set the numbers to compare with"
        : `${field} is ${bounds.join(" and ")}`;
    }
    case "time": {
      const { after, before } = (condition as { time: { after?: string; before?: string } }).time;
      if (after && before) return `Between ${after} and ${before}`;
      if (after) return `After ${after}`;
      return before ? `Before ${before}` : "At certain times";
    }
    case "state": {
      const { entity, status } = (condition as { state: { entity: string; status: string } }).state;
      const system = names.targets?.({ dimension: "systems", id: entity }) ?? "The system";
      return `${system} is ${literalWords(status)}`;
    }
    case "outcome": {
      const outcome = condition as OutcomeCondition;
      return summarizeOutcomeCondition({
        condition: outcome,
        label: names.outcome?.(outcome.outcome.id),
        names: names.targets,
        provision: names.subjectCardinality,
      });
    }
  }
}

/**
 * Whether another step reads the result of step `id` (`artifacts.<id>` or
 * `artifacts["<id>"]` anywhere in the definition).
 */
export function isResultUsed({
  definition,
  id,
}: {
  definition: unknown;
  id: string;
}): boolean {
  const text = JSON.stringify(definition).replaceAll(String.raw`\"`, "'").replaceAll('"', "'");
  if (text.includes(`artifacts['${id}']`)) return true;
  return text
    .split(`artifacts.${id}`)
    .slice(1)
    .some((rest) => !/^[\w-]/.test(rest));
}

/** A producing step says that later steps use its result, when they do. */
export function withResultNote({
  summary,
  used,
}: {
  summary: string | undefined;
  used: boolean;
}): string | undefined {
  if (!used) return summary;
  const note = "later steps use its result";
  return summary ? `${summary}, ${note}` : capitalize(note);
}
