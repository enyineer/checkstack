/**
 * Pure helpers for outcome triggers and outcome conditions in the editor:
 * which registered triggers are outcomes, which behaviors an outcome offers,
 * target editing (toggle an id, dimension coverage) and the sentence-form
 * summaries shown on the rows.
 *
 * Kept free of React and `@checkstack/ui` runtime imports so bun can test it.
 */
import {
  
  isSubjectTarget,
  subjectAvailableFor,
  type TriggerSubjectProvision,
  selectionIds,
  selectionDimensions,
  isBuiltinTargetDimension,
} from "@checkstack/automation-common";
import type {
  ActionInput,
  AutomationDefinition,
  ConditionMatch,
  IfNoSubject,
  OutcomeCondition,
  OutcomeInfo,
  PreviewTargetResult,
  Target,
  TargetDimension,
  TargetSelection,
  BuiltinTargetDimension,
  Trigger,
  TriggerBehavior,
  TriggerInfo,
  TriggerOutcomeInfo,
} from "@checkstack/automation-common";
import { storedDurationToMs, formatDuration, countLabel } from "@checkstack/common";

/** Every target dimension, in display order (mirrors `TARGET_DIMENSIONS`). */
export const TARGET_DIMENSION_ORDER: readonly BuiltinTargetDimension[] = [
  "systems",
  "groups",
  "environments",
  "teams",
];

/**
 * The display meta of a dimension: the built-in table, or a neutral fallback
 * for a plugin-contributed dimension (its label comes from the backend).
 */
export function dimensionMetaOf(dimension: string): TargetDimensionMeta {
  return (
    (TARGET_DIMENSION_META as Record<string, TargetDimensionMeta | undefined>)[dimension] ?? {
      label: dimension,
      heading: dimension,
      singular: "item",
      plural: "items",
      searchFor: dimension,
    }
  );
}

export interface TargetDimensionMeta {
  /** Tab label. */
  label: string;
  /** Heading of the dimension's chips. Environments are a scope, not a union. */
  heading: string;
  singular: string;
  plural: string;
  /** What the search field looks through, in the plural: "systems". */
  searchFor: string;
}

export const TARGET_DIMENSION_META: Record<BuiltinTargetDimension, TargetDimensionMeta> = {
  systems: {
    label: "Systems",
    heading: "Systems",
    singular: "system",
    plural: "systems",
    searchFor: "systems",
  },
  groups: {
    label: "Groups",
    heading: "Groups",
    singular: "group",
    plural: "groups",
    searchFor: "groups",
  },
  environments: {
    label: "Environments",
    heading: "Limit to environments",
    singular: "environment",
    plural: "environments",
    searchFor: "environments",
  },
  teams: {
    label: "Teams",
    heading: "Teams",
    singular: "team",
    plural: "teams",
    searchFor: "teams",
  },
};

/** Whether a target edit adds to the include part or to `exclude`. */
export type TargetMode = "include" | "exclude";

// ─── Registry reading ────────────────────────────────────────────────────

/**
 * True when the registry entry is offered as an outcome TRIGGER. A
 * condition-only outcome (a flag the backend may add) is not.
 */
export function offersOutcomeTrigger(info: TriggerInfo): boolean {
  const outcome = info.outcome;
  if (!outcome) return false;
  return !("conditionOnly" in outcome && outcome.conditionOnly === true);
}

/** True when the outcome can be used as a condition: a state with a condition label. */
export function offersOutcomeCondition(info: TriggerInfo): boolean {
  const outcome = info.outcome;
  return (
    outcome !== undefined &&
    outcome.shape === "state" &&
    typeof outcome.conditionLabel === "string" &&
    outcome.conditionLabel.length > 0
  );
}

/**
 * True when the outcome supports the `first` / `all` behaviors: only state
 * outcomes, and not when the backend says it cannot list instances. When the
 * registry does not say, they are offered and the save validation explains a
 * rejection.
 */
export function supportsAggregateBehavior(outcome: TriggerOutcomeInfo | undefined): boolean {
  if (!outcome || outcome.shape !== "state") return false;
  return outcome.supportsAggregate !== false;
}

export interface BehaviorOption {
  value: TriggerBehavior;
  label: string;
  description: string;
}

/** The "Trigger when" choices an outcome offers, in display order. */
export function behaviorOptions(outcome: TriggerOutcomeInfo | undefined): BehaviorOption[] {
  const noun = entityNoun(outcome);
  const each: BehaviorOption = {
    value: "each",
    label: "Each",
    description: `One run for every ${noun} it happens to; the run is about that ${noun}.`,
  };
  if (!supportsAggregateBehavior(outcome)) return [each];
  return [
    each,
    {
      value: "first",
      label: "First",
      description: `One run when it happens to the first ${noun}, none for the others.`,
    },
    {
      value: "all",
      label: "All",
      description: `One run when it is true for every ${noun}.`,
    },
  ];
}

/**
 * What one member of a target is called in the editor's wording. Targets
 * select systems (an instance may be a system's environment slice), so the
 * default noun is "system"; an outcome whose instances are something else
 * declares its own `noun` (the incident outcomes say "incident").
 */
export function entityNoun(outcome: TriggerOutcomeInfo | undefined): string {
  return outcome?.noun ?? "system";
}

export const MATCH_OPTIONS: ReadonlyArray<{ value: ConditionMatch; label: string; description: string }> = [
  { value: "any", label: "Any", description: "Met when it is true for at least one of the systems." },
  { value: "all", label: "All", description: "Met only when it is true for every one of the systems." },
];

// ─── Target editing ──────────────────────────────────────────────────────

/** Ids a selection lists for one dimension. */
export function idsOf({
  selection,
  dimension,
}: {
  selection: TargetSelection | undefined;
  dimension: TargetDimension;
}): string[] {
  return selectionIds({ selection, dimension });
}

/**
 * A copy of a selection with one dimension's ids replaced: a built-in
 * dimension lives under its own key, a contributed one under `extra`.
 */
function withDimensionIds<T extends TargetSelection>({
  selection,
  dimension,
  ids,
}: {
  selection: T;
  dimension: TargetDimension;
  ids: string[];
}): T {
  if (isBuiltinTargetDimension(dimension)) return { ...selection, [dimension]: ids };
  return { ...selection, extra: { ...selection.extra, [dimension]: ids } };
}

/** The ids of one dimension in the include part or in `exclude`. */
export function targetIds({
  target,
  dimension,
  mode,
}: {
  target: Target | undefined;
  dimension: TargetDimension;
  mode: TargetMode;
}): string[] {
  const selection = mode === "include" ? target : target?.exclude;
  return idsOf({ selection, dimension });
}

function cleanSelection(selection: TargetSelection): TargetSelection | undefined {
  const next: TargetSelection = {};
  for (const dimension of TARGET_DIMENSION_ORDER) {
    const ids = selection[dimension];
    if (ids && ids.length > 0) next[dimension] = ids;
  }
  const extra = Object.fromEntries(
    Object.entries(selection.extra ?? {}).filter(([, ids]) => ids.length > 0),
  );
  if (Object.keys(extra).length > 0) next.extra = extra;
  return Object.keys(next).length > 0 ? next : undefined;
}

/**
 * Drop empty id lists and an empty `exclude`. Returns `undefined` when the
 * target selects nothing at all, so an untouched picker stores no target.
 */
export function normalizeTarget(target: Target | undefined): Target | undefined {
  if (!target) return undefined;
  const { exclude, subject, ...include } = target;
  const cleanInclude = cleanSelection(include) ?? {};
  const cleanExclude = exclude ? cleanSelection(exclude) : undefined;
  const next: Target = {
    ...(subject === true ? { subject: true as const } : {}),
    ...cleanInclude,
    ...(cleanExclude ? { exclude: cleanExclude } : {}),
  };
  return Object.keys(next).length > 0 ? next : undefined;
}

/** Dimensions "This run's system" replaces (environments stay a scope). */
const SUBJECT_REPLACES: readonly BuiltinTargetDimension[] = ["systems", "groups", "teams"];

/**
 * Switch "This run's system" on or off. On, it replaces picked systems,
 * groups and teams (a subject target lists none) and keeps environments
 * (a scope) and exclude.
 */
export function setSubjectTarget({
  target,
  on,
}: {
  target: Target | undefined;
  on: boolean;
}): Target | undefined {
  const base: Target = { ...target };
  if (!on) {
    delete base.subject;
    return normalizeTarget(base);
  }
  for (const dimension of SUBJECT_REPLACES) delete base[dimension];
  return normalizeTarget({ ...base, subject: true });
}

/** Add or remove one id in the include part or in `exclude`. */
export function toggleTargetId({
  target,
  dimension,
  id,
  mode,
}: {
  target: Target | undefined;
  dimension: TargetDimension;
  id: string;
  mode: TargetMode;
}): Target | undefined {
  const current = targetIds({ target, dimension, mode });
  const nextIds = current.includes(id)
    ? current.filter((existing) => existing !== id)
    : [...current, id];
  const base: Target = target ?? {};
  if (mode === "include") {
    // Picking systems, groups or teams replaces "This run's system".
    const { subject: _subject, ...rest } = base;
    const keepSubject = !(SUBJECT_REPLACES as readonly string[]).includes(dimension) || nextIds.length === 0;
    return normalizeTarget({
      ...withDimensionIds({ selection: keepSubject ? base : rest, dimension, ids: nextIds }),
    });
  }
  return normalizeTarget({
    ...base,
    exclude: withDimensionIds({ selection: base.exclude ?? {}, dimension, ids: nextIds }),
  });
}

/** Dimensions a target uses, in the include part or in `exclude`. */
export function usedDimensions(target: Target | undefined): TargetDimension[] {
  if (!target) return [];
  return [
    ...new Set([
      ...selectionDimensions(target),
      ...selectionDimensions(target.exclude),
    ]),
  ];
}

/** True when every dimension the target uses is one the outcome supports. */
export function targetFitsDimensions({
  target,
  dimensions,
}: {
  target: Target | undefined;
  dimensions: readonly TargetDimension[];
}): boolean {
  return usedDimensions(target).every((dimension) => dimensions.includes(dimension));
}

/** Union of the dimensions of every outcome, in display order. */
export function allOutcomeDimensions(
  triggers: readonly TriggerInfo[],
  outcomes: readonly OutcomeInfo[] = [],
): TargetDimension[] {
  const seen = new Set<TargetDimension>();
  for (const info of triggers) {
    for (const dimension of info.outcome?.targetDimensions ?? []) seen.add(dimension);
  }
  for (const outcome of outcomes) {
    for (const dimension of outcome.targetDimensions) seen.add(dimension);
  }
  return TARGET_DIMENSION_ORDER.filter((dimension) => seen.has(dimension));
}

/** True when a target lists at least one id to include. */
export function hasInclude(target: Target | undefined): boolean {
  if (!target) return false;
  if (isSubjectTarget(target)) return true;
  return TARGET_DIMENSION_ORDER.some((dimension) => (target[dimension]?.length ?? 0) > 0);
}

// ─── Sentences ───────────────────────────────────────────────────────────

/** Looks up the display name of a target id (from search results). */
export type TargetNameLookup = (input: {
  dimension: TargetDimension;
  id: string;
}) => string | undefined;

function countPhrase({ count, dimension }: { count: number; dimension: TargetDimension }): string {
  const meta = dimensionMetaOf(dimension);
  return `${count} ${count === 1 ? meta.singular : meta.plural}`;
}

/** Names shown before "+N" in a row summary. */
const NAMES_SHOWN = 2;

/**
 * One dimension of a target: "group Payments" for a single named id,
 * "3 systems: A, B, +1" when some names are known, "3 systems" otherwise.
 */
export function dimensionPhrase({
  ids,
  dimension,
  names,
}: {
  ids: readonly string[];
  dimension: TargetDimension;
  names?: TargetNameLookup;
}): string {
  const meta = dimensionMetaOf(dimension);
  const known = names
    ? ids.flatMap((id) => {
        const name = names({ dimension, id });
        return name === undefined ? [] : [name];
      })
    : [];
  if (ids.length === 1 && known.length === 1) return `${meta.singular} ${known[0]}`;
  const count = countPhrase({ count: ids.length, dimension });
  if (known.length === 0) return count;
  const shown = known.slice(0, NAMES_SHOWN);
  const rest = ids.length - shown.length;
  return `${count}: ${shown.join(", ")}${rest > 0 ? `, +${rest}` : ""}`;
}

/** Split ids into lists of at most `size` (the id-lookup cap). */
export function chunkIds({ ids, size }: { ids: readonly string[]; size: number }): string[][] {
  const chunks: string[][] = [];
  for (let start = 0; start < ids.length; start += size) {
    chunks.push(ids.slice(start, start + size));
  }
  return chunks;
}

/** The systems an action's config names as they are (not worked out in the run). */
export function literalSystemIds(config: unknown): string[] {
  if (!config || typeof config !== "object") return [];
  const { systemId, systemIds } = config as Record<string, unknown>;
  return [systemId, systemIds]
    .flat()
    .filter((id): id is string => typeof id === "string" && id !== "" && !id.includes("{{"));
}

/**
 * Every id a definition's targets name, per dimension (include and exclude,
 * outcome triggers and outcome conditions at any depth), sorted and unique,
 * so one name lookup per dimension serves every row.
 */
export function collectTargetIds(definition: unknown): Record<TargetDimension, string[]> {
  const found: Record<TargetDimension, Set<string>> = {
    systems: new Set(),
    groups: new Set(),
    environments: new Set(),
    teams: new Set(),
  };
  const addSelection = (selection: unknown) => {
    if (!selection || typeof selection !== "object") return;
    const record = selection as Record<string, unknown>;
    for (const dimension of TARGET_DIMENSION_ORDER) {
      const ids = record[dimension];
      if (!Array.isArray(ids)) continue;
      for (const id of ids) if (typeof id === "string" && id.length > 0) found[dimension].add(id);
    }
  };
  const addSystems = (ids: unknown) => {
    if (!Array.isArray(ids)) return;
    for (const id of ids) {
      if (typeof id === "string" && id.length > 0 && !id.includes("{{")) found.systems.add(id);
    }
  };
  const visit = (node: unknown) => {
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }
    if (!node || typeof node !== "object") return;
    const record = node as Record<string, unknown>;
    if (record.target && typeof record.target === "object") {
      addSelection(record.target);
      addSelection((record.target as Record<string, unknown>).exclude);
    }
    // Systems a step or a condition names outside a target: a card says their
    // names too.
    addSystems(literalSystemIds(record.config));
    if (record.set_subject) addSystems((record.set_subject as Record<string, unknown>).systems);
    if (record.state && typeof record.state === "object") {
      addSystems([(record.state as Record<string, unknown>).entity]);
    }
    for (const value of Object.values(record)) {
      if (value && typeof value === "object") visit(value);
    }
  };
  visit(definition);
  return {
    systems: [...found.systems].toSorted(),
    groups: [...found.groups].toSorted(),
    environments: [...found.environments].toSorted(),
    teams: [...found.teams].toSorted(),
  };
}

function selectionPhrase({
  selection,
  dimensions,
  names,
}: {
  selection: TargetSelection | undefined;
  dimensions: readonly TargetDimension[];
  names?: TargetNameLookup;
}): string[] {
  const parts: string[] = [];
  for (const dimension of dimensions) {
    const ids = idsOf({ selection, dimension });
    if (ids.length === 0) continue;
    parts.push(dimensionPhrase({ ids, dimension, names }));
  }
  return parts;
}

/**
 * The target as a short phrase: "group payments, 2 systems in 1 environment,
 * except 1 system". "no target" when it selects nothing.
 */
export function describeTarget({
  target,
  names,
}: {
  target: Target | undefined;
  names?: TargetNameLookup;
}): string {
  if (!target || !hasInclude(target)) return "no target";
  if (isSubjectTarget(target)) {
    return describeSubjectTarget({ target, names, provision: "one", match: "any" });
  }
  const include = selectionPhrase({
    selection: target,
    dimensions: ["systems", "groups", "teams"],
    names,
  });
  const scope = selectionPhrase({ selection: target, dimensions: ["environments"], names });
  const exclude = selectionPhrase({
    selection: target.exclude,
    dimensions: TARGET_DIMENSION_ORDER,
    names,
  });
  let text = include.length > 0 ? include.join(", ") : "every system";
  if (scope.length > 0) text += ` in ${scope.join(", ")}`;
  if (exclude.length > 0) text += `, except ${exclude.join(", ")}`;
  return text;
}

/** What a trigger or condition without systems asks for, wherever it shows. */
export const PICK_SYSTEMS = "Pick the systems this is about";

const BEHAVIOR_PHRASE: Record<TriggerBehavior, string> = {
  each: "every time",
  first: "first time only",
  all: "when all of them match",
};

/**
 * Sentence summary of an outcome trigger's row:
 * "When group payments: System becomes unhealthy, every time".
 */
export function summarizeOutcomeTrigger({
  trigger,
  label,
  names,
}: {
  trigger: Trigger;
  label: string;
  names?: TargetNameLookup;
}): string {
  if (!hasInclude(trigger.target)) return PICK_SYSTEMS;
  const parts = [
    `When ${describeTarget({ target: trigger.target, names })}: ${label}`,
    BEHAVIOR_PHRASE[trigger.behavior ?? "each"],
  ];
  if (trigger.filter) parts.push("only when its condition is met");
  if (trigger.for) parts.push(forPhrase(trigger.for));
  if (trigger.window) {
    parts.push(
      `after it happened ${countLabel({ count: trigger.window.count, singular: "time" })} within ${formatDuration({ ms: trigger.window.minutes * 60_000 })}`,
    );
  }
  return parts.join(", ");
}

/** "if it lasts 5 minutes" */
export function forPhrase(duration: NonNullable<OutcomeCondition["outcome"]["for"]>): string {
  if ("template" in duration) return "if it lasts for a time worked out during the run";
  const ms = storedDurationToMs({ value: duration, storedAs: "object" });
  return `if it lasts ${formatDuration({ ms: ms ?? 0 })}`;
}

/**
 * Sentence summary of an outcome condition:
 * "Any of group payments: System is in maintenance, if it lasts 10 minutes".
 */
export function summarizeOutcomeCondition({
  condition,
  label,
  names,
  provision = "one",
}: {
  condition: OutcomeCondition;
  label: string | undefined;
  names?: TargetNameLookup;
  /** Whether runs are about one system or may be about several. */
  provision?: SubjectCardinality;
}): string {
  const { outcome } = condition;
  const match = outcome.match ?? "any";
  if (isSubjectTarget(outcome.target)) {
    return subjectConditionSentence({ condition, label, names, provision });
  }
  if (!hasInclude(outcome.target)) return PICK_SYSTEMS;
  const target = describeTarget({ target: outcome.target, names });
  const text = `${match === "all" ? "All" : "Any"} of ${target}: ${label ?? "an unknown check"}`;
  return outcome.for ? `${text}, ${forPhrase(outcome.for)}` : text;
}

/**
 * The live preview chip: "Matches 14 systems · 2 hidden". Undefined when the
 * target cannot be previewed (no provider).
 */
export function previewChipText(result: PreviewTargetResult): string | undefined {
  if (!result.available) return undefined;
  if (result.subject && !result.subject.resolved) return "Resolved when the automation runs";
  const systems = `${result.systemCount} ${result.systemCount === 1 ? "system" : "systems"}`;
  const parts = [`Matches ${systems}`];
  if (result.hiddenCount > 0) parts.push(`${result.hiddenCount} hidden`);
  return parts.join(" · ");
}

// ─── Seeds ───────────────────────────────────────────────────────────────

/** A new outcome condition, with the target picked in the Add dialog if any. */
export function makeOutcomeCondition({
  outcomeId,
  target,
}: {
  outcomeId: string;
  target?: Target;
}): OutcomeCondition {
  return { outcome: { id: outcomeId, target: target ?? {}, match: "any" } };
}

/**
 * Whether an outcome condition shows its "held for at least" control, and
 * whether it can still be switched on. Unsupported (`supportsHeldSince`
 * false) hides it, except that a stored value stays visible (flagged) so it
 * is never dropped silently. Unknown support shows it.
 */
export function heldForControl({
  supportsHeldSince,
  hasValue,
}: {
  supportsHeldSince: boolean | undefined;
  hasValue: boolean;
}): { visible: boolean; canEnable: boolean; unsupported: boolean } {
  const unsupported = supportsHeldSince === false;
  return { visible: !unsupported || hasValue, canEnable: !unsupported, unsupported };
}

// ─── This run's system (the run subject) ─────────────────────────────────



/** Whether a run is about one system or may be about several. */
export type SubjectCardinality = "one" | "many";

/** "this run's system" or "any of / all of this run's systems". */
export function subjectWho({
  provision,
  match,
}: {
  provision: SubjectCardinality;
  match: ConditionMatch;
}): string {
  if (provision === "one") return "this run's system";
  return match === "all" ? "all of this run's systems" : "any of this run's systems";
}

/** The subject target with its scope: "this run's system in env Prod, except ...". */
function describeSubjectTarget({
  target,
  names,
  provision,
  match,
}: {
  target: Target;
  names?: TargetNameLookup;
  provision: SubjectCardinality;
  match: ConditionMatch;
}): string {
  const scope = selectionPhrase({ selection: target, dimensions: ["environments"], names });
  const exclude = selectionPhrase({
    selection: target.exclude,
    dimensions: TARGET_DIMENSION_ORDER,
    names,
  });
  let text = subjectWho({ provision, match });
  if (scope.length > 0) text += ` in ${scope.join(", ")}`;
  if (exclude.length > 0) text += `, except ${exclude.join(", ")}`;
  return text;
}

/** "is in maintenance" from "System is in maintenance"; else ': "<label>"'. */
function conditionPredicate({ label, plural }: { label: string; plural: boolean }): string {
  // `\S` keeps the quantifiers disjoint (no polynomial backtracking); a trimmed
  // label never ends in whitespace, so it is the same match as `\s+(.+)`.
  const match = /^system\s+(\S.*)$/i.exec(label.trim());
  if (!match) return `: ${label}`;
  const rest = match[1]!;
  return ` ${plural ? rest.replace(/^is /, "are ").replace(/^has /, "have ") : rest}`;
}

function capitalize(text: string): string {
  return text.length === 0 ? text : text[0]!.toUpperCase() + text.slice(1);
}

export const IF_NO_SUBJECT_OPTIONS: ReadonlyArray<{
  value: IfNoSubject;
  label: string;
  description: string;
}> = [
  {
    value: "fail",
    label: "Not met",
    description: "Without a system the condition is not met.",
  },
  {
    value: "pass",
    label: "Met",
    description: "Without a system the condition counts as met.",
  },
  {
    value: "stop",
    label: "Stop the run",
    description: "Without a system the run stops here, without an error.",
  },
];

/**
 * A condition on this run's system as a sentence: "This run's system is in
 * maintenance", "All of this run's systems are in maintenance in environment
 * Prod, if it lasts 10 minutes, or the run has no system".
 */
export function subjectConditionSentence({
  condition,
  label,
  names,
  provision,
}: {
  condition: OutcomeCondition;
  label: string | undefined;
  names?: TargetNameLookup;
  provision: SubjectCardinality;
}): string {
  const { outcome } = condition;
  const match = outcome.match ?? "any";
  const who = describeSubjectTarget({ target: outcome.target, names, provision, match });
  const plural = provision === "many" && match === "all";
  let text = `${capitalize(who)}${conditionPredicate({ label: label ?? "an unknown check", plural })}`;
  if (outcome.for) text += `, ${forPhrase(outcome.for)}`;
  const ifNoSubject = outcome.ifNoSubject ?? "fail";
  if (ifNoSubject !== "fail") {
    text += ifNoSubject === "pass" ? ", or the run has no system" : "; stops the run without a system";
  }
  return text;
}

function containsSetSubject(actions: readonly ActionInput[]): boolean {
  for (const action of actions) {
    if (action.enabled === false) continue;
    if ("set_subject" in action) return true;
    if ("choose" in action) {
      if (action.choose.some((branch) => containsSetSubject(branch.sequence))) return true;
      if (action.else && containsSetSubject(action.else)) return true;
    } else if ("parallel" in action) {
      if (containsSetSubject(action.parallel)) return true;
    } else if ("sequence" in action) {
      if (containsSetSubject(action.sequence)) return true;
    } else if ("repeat" in action && containsSetSubject(action.repeat.sequence)) return true;
  }
  return false;
}

export interface SubjectAvailability {
  /** False: no trigger is about a system and no set_subject step may run before the condition. */
  available: boolean;
  /** How many systems a run can be about, for the sentences. */
  cardinality: SubjectCardinality;
  /** Why the "This run's system" chip is disabled. */
  reason?: string;
}

export const SUBJECT_UNAVAILABLE_REASON =
  "No trigger of this automation is about a system and no \"Set this run's system\" step runs before this condition, so the run never has a system here. Use a trigger about a system (an outcome trigger) or add a \"Set this run's system\" step before it.";

/**
 * Whether "This run's system" can be used for a condition, from each
 * trigger's `providesSubject` and the `set_subject` steps that may run
 * before it. The rule is `subjectAvailableFor` from automation-common, the
 * same one the backend's save warning uses. Without `body` (a summary row),
 * only the cardinality matters and it is always available.
 */
export function subjectAvailability({
  definition,
  triggers,
  body,
}: {
  definition: Pick<AutomationDefinition, "triggers" | "conditions" | "actions">;
  triggers: readonly TriggerInfo[];
  /** The condition's `outcome` object, as held by the definition. */
  body?: OutcomeCondition["outcome"];
}): SubjectAvailability {
  const provisions: Array<TriggerSubjectProvision | undefined> = definition.triggers.map(
    (trigger) => triggers.find((info) => info.qualifiedId === trigger.event)?.providesSubject,
  );
  const setsSubject = containsSetSubject(definition.actions);
  const available =
    body === undefined || subjectAvailableFor({ definition, provisions, body });
  const cardinality: SubjectCardinality =
    setsSubject || provisions.includes("many") ? "many" : "one";
  return available
    ? { available, cardinality }
    : { available, cardinality, reason: SUBJECT_UNAVAILABLE_REASON };
}

export { SUBJECT_TARGET_LABEL } from "@checkstack/automation-common";