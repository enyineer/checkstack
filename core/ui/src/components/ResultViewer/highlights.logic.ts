/**
 * From rule outcomes to in-place highlights, rule ordering, pick suggestions
 * and the plain-language verdict line.
 */
import {
  RESULT_VERDICT_WORD,
  ruleSentence,
  suggestMeasuredBound,
  type ResultEnvelope,
  type ResultGroupOutcome,
  type ResultRuleOutcome,
  type ResultVerdict,
  type RuleOperator,
  formatDuration,
} from "@checkstack/common";
import { readableJsonPath } from "@checkstack/common/host";

/** A measured duration in the shared compact style ("312ms", "1.4s"). */
const measuredDuration = (ms: number): string =>
  formatDuration({ ms, style: "compact", fractional: true });

export type HighlightVerdict = "fail" | "error" | "pass";

/** One value to mark in place. */
export interface ResultHighlight {
  sectionId: string;
  path: string;
  verdict: HighlightVerdict;
  ruleId: string;
  message?: string;
}

/** DOM id of a rule's sentence, for `aria-describedby` on its value. */
export function ruleDomId({ viewerId, ruleId }: { viewerId: string; ruleId: string }): string {
  return `${viewerId}-rule-${ruleId.replaceAll(/[^\w-]/g, "_")}`;
}

/** Highlights for every rule with a location (failing + error + passing). */
export function highlightsFromRules(
  rules: ReadonlyArray<ResultRuleOutcome> | undefined,
): ResultHighlight[] {
  const out: ResultHighlight[] = [];
  for (const rule of rules ?? []) {
    if (!rule.location) continue;
    if (rule.state === "skipped") continue;
    out.push({
      sectionId: rule.location.sectionId,
      path: rule.location.path,
      verdict: rule.state === "pass" ? "pass" : rule.state,
      ruleId: rule.ruleId,
      ...(rule.message ? { message: rule.message } : {}),
    });
  }
  return out;
}

const VERDICT_RANK: Record<HighlightVerdict, number> = { pass: 0, error: 1, fail: 2 };

/** Index highlights by section then path; the worst verdict wins per path. */
export function indexHighlights(
  highlights: ReadonlyArray<ResultHighlight>,
): Map<string, Map<string, ResultHighlight>> {
  const index = new Map<string, Map<string, ResultHighlight>>();
  for (const highlight of highlights) {
    let section = index.get(highlight.sectionId);
    if (!section) {
      section = new Map();
      index.set(highlight.sectionId, section);
    }
    const existing = section.get(highlight.path);
    if (!existing || VERDICT_RANK[highlight.verdict] > VERDICT_RANK[existing.verdict]) {
      section.set(highlight.path, highlight);
    }
  }
  return index;
}

/** Failing/error highlights in display order, for n / Shift+N navigation. */
export function failingHighlights(
  highlights: ReadonlyArray<ResultHighlight>,
): ResultHighlight[] {
  return highlights.filter((highlight) => highlight.verdict !== "pass");
}

const STATE_ORDER: Record<ResultRuleOutcome["state"], number> = {
  fail: 0,
  error: 1,
  pass: 2,
  skipped: 3,
};

/** A block in the rules panel: a group with its members, or a lone rule. */
export type RuleBlock =
  | { kind: "group"; group: ResultGroupOutcome; rules: ResultRuleOutcome[]; order: number }
  | { kind: "rule"; rule: ResultRuleOutcome; order: number };

function groupState(group: ResultGroupOutcome): ResultRuleOutcome["state"] {
  return group.state;
}

/**
 * Rules panel blocks: failing and erroring first, then passing, then
 * skipped. Group members stay under their group; config order is kept
 * within a state.
 */
export function orderRuleBlocks({
  rules,
  groups,
}: {
  rules: ReadonlyArray<ResultRuleOutcome>;
  groups?: ReadonlyArray<ResultGroupOutcome>;
}): RuleBlock[] {
  const blocks: Array<RuleBlock & { position: number }> = [];
  const seenGroups = new Set<string>();
  for (const [position, rule] of rules.entries()) {
    if (rule.groupId) {
      if (seenGroups.has(rule.groupId)) continue;
      seenGroups.add(rule.groupId);
      const group = groups?.find((candidate) => candidate.groupId === rule.groupId);
      const members = rules.filter((candidate) => candidate.groupId === rule.groupId);
      if (group) {
        blocks.push({
          kind: "group",
          group,
          rules: members.toSorted((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state]),
          order: STATE_ORDER[groupState(group)],
          position,
        });
        continue;
      }
      for (const member of members) {
        blocks.push({ kind: "rule", rule: member, order: STATE_ORDER[member.state], position });
      }
      continue;
    }
    blocks.push({ kind: "rule", rule, order: STATE_ORDER[rule.state], position });
  }
  return blocks
    .toSorted((a, b) => a.order - b.order || a.position - b.position)
    .map(({ position: _position, ...block }) => block);
}

/** The rule blocks of one check item (collector instance). */
export interface RuleItemBlocks {
  itemId: string;
  itemLabel: string;
  blocks: RuleBlock[];
  /** Failing + erroring blocks of the item. */
  failing: number;
  /** The rule a click on the item jumps to (selects the item's tab). */
  firstRule: ResultRuleOutcome;
}

/**
 * The ordered blocks split by check item, when the result has MORE THAN ONE
 * item: each item once, in the order its first block appears (so items with
 * a failing rule come first). Returns `undefined` for a single-item result,
 * which needs no item headings.
 */
export function ruleBlocksByItem(blocks: ReadonlyArray<RuleBlock>): RuleItemBlocks[] | undefined {
  const byItem = new Map<string, RuleItemBlocks>();
  for (const block of blocks) {
    const first = block.kind === "rule" ? block.rule : block.rules[0];
    if (!first) continue;
    const itemId = first.itemId ?? "";
    const entry =
      byItem.get(itemId) ??
      ({
        itemId,
        itemLabel: first.itemLabel ?? first.itemId ?? "Check",
        blocks: [],
        failing: 0,
        firstRule: first,
      } satisfies RuleItemBlocks);
    entry.blocks.push(block);
    const state = block.kind === "rule" ? block.rule.state : block.group.state;
    if (state === "fail" || state === "error") entry.failing += 1;
    byItem.set(itemId, entry);
  }
  return byItem.size > 1 ? [...byItem.values()] : undefined;
}

/**
 * Counts by state for the panel header and the live announcement. A group
 * counts ONCE, by its own outcome: a None-of member that "fails" (its rule
 * does not hold) is exactly what the group wants, so counting members would
 * report "1 failing" on a passing run.
 */
export function ruleCounts({
  rules,
  groups,
}: {
  rules: ReadonlyArray<ResultRuleOutcome> | undefined;
  groups?: ReadonlyArray<ResultGroupOutcome>;
}): Record<ResultRuleOutcome["state"], number> {
  const counts = { pass: 0, fail: 0, error: 0, skipped: 0 };
  const known = new Set((groups ?? []).map((group) => group.groupId));
  for (const rule of rules ?? []) {
    if (rule.groupId && known.has(rule.groupId)) continue;
    counts[rule.state] += 1;
  }
  for (const group of groups ?? []) counts[group.state] += 1;
  return counts;
}

const TYPE_WORDS: Record<string, string> = {
  string: "text",
  number: "number",
  boolean: "true/false",
  null: "null",
  array: "list",
  object: "object",
};

/** "text" / "number" / ... for an actual value type. */
export function typeWord(type: string | undefined): string | undefined {
  return type ? TYPE_WORDS[type] : undefined;
}

/** The rule of an outcome as one sentence, in the editor's words. */
export function outcomeSentence(rule: ResultRuleOutcome): string {
  return ruleSentence({
    label: rule.label ?? rule.field,
    ...(rule.jsonPath ? { jsonPath: rule.jsonPath } : {}),
    operator: rule.operator,
    ...(rule.value === undefined ? {} : { value: rule.value }),
    ...(rule.unit ? { unit: rule.unit } : {}),
    ...(rule.match ? { match: rule.match } : {}),
    ...(rule.index === undefined ? {} : { index: rule.index }),
  });
}

/** How one rule outcome is shown: its state word, its tone and one detail line. */
export interface OutcomePresentation {
  label: string;
  /** `neutral`: a group member whose own result does not count against the run. */
  state: ResultRuleOutcome["state"] | "neutral";
  /** Draw the row as a problem (red edge). */
  flagged: boolean;
  /** One clear sentence of what was seen, or nothing. */
  detail?: string;
}

/** The observed value with its type ("200 (number)"), for a rule that compares another type. */
function observedWithType(rule: ResultRuleOutcome): string | undefined {
  const type = typeWord(rule.actualType);
  return rule.actual === undefined ? undefined : `${rule.actual}${type ? ` (${type})` : ""}`;
}

/** The check items that failed for one and the same reason. */
export interface ItemErrorGroup {
  /** "All 5 requests failed", "GET https://example.com failed". */
  title: string;
  message: string;
  /** The names of the items, when the title counts them. */
  names: string[];
}

/**
 * The items that could not run, once per reason: five requests to a server
 * that is down are one problem, not five.
 */
export function groupItemErrors({
  itemErrors,
  itemCount,
}: {
  itemErrors: NonNullable<ResultEnvelope["itemErrors"]>;
  /** How many check items ran, when known: "All 5 requests failed". */
  itemCount?: number;
}): ItemErrorGroup[] {
  return [...Map.groupBy(itemErrors, ({ message }) => message)].map(([message, items]) => {
    const names = items.map(({ itemLabel }) => itemLabel ?? "An item");
    if (items.length === 1) return { title: `${names[0]} failed`, message, names: [] };
    const nouns = new Set(items.map(({ itemNoun }) => itemNoun ?? "check items"));
    const noun = nouns.size === 1 ? [...nouns][0] : "check items";
    const count = items.length === itemCount ? `All ${items.length}` : `${items.length}`;
    return { title: `${count} ${noun} failed`, message, names };
  });
}

/**
 * The state word, tone and detail of a rule outcome. Inside a "None of"
 * group a member that holds is a MATCH that counts against the group, and
 * one that does not hold is fine, so neither is shown as a plain
 * pass / fail; a member that did not hold inside a passing "Any of" group
 * is not a problem either. Everything else says what was seen in one
 * sentence ("Got 200.") instead of repeating the rule.
 */
export function outcomePresentation({
  rule,
  group,
}: {
  rule: ResultRuleOutcome;
  group?: Pick<ResultGroupOutcome, "mode" | "state">;
}): OutcomePresentation {
  const seen = rule.actual;
  const missing = rule.reason === "notFound";
  if (group?.mode === "none" && !missing && (rule.state === "pass" || rule.state === "fail")) {
    return rule.state === "pass"
      ? { label: "Matched (counts against)", state: "neutral", flagged: false, ...(seen ? { detail: `Got ${seen}.` } : {}) }
      : { label: "Did not match", state: "neutral", flagged: false };
  }
  if (group?.mode === "any" && group.state === "pass" && rule.state === "fail") {
    return { label: "Did not hold", state: "neutral", flagged: false, ...(seen ? { detail: `Got ${seen}.` } : {}) };
  }
  switch (rule.state) {
    case "pass": {
      return { label: "Passed", state: "pass", flagged: false };
    }
    case "skipped": {
      return { label: "Skipped", state: "skipped", flagged: false, detail: "Field not present, so the rule was skipped." };
    }
    case "error": {
      return { label: "Error", state: "error", flagged: true, detail: rule.message ?? "The rule could not be checked." };
    }
    case "fail": {
      if (missing) return { label: "Failed", state: "fail", flagged: true, detail: "Field not present in the result." };
      if (seen && rule.reason === "wrongType") {
        return { label: "Failed", state: "fail", flagged: true, detail: `Got ${observedWithType(rule)}, a different type than the rule compares.` };
      }
      if (seen) return { label: "Failed", state: "fail", flagged: true, detail: `Got ${seen}.` };
      return { label: "Failed", state: "fail", flagged: true, ...(rule.message ? { detail: rule.message } : {}) };
    }
  }
}

/** The headroom bound for a number read with a unit (a measurement), else undefined. */
function measuredBound({ value, unit }: { value: unknown; unit?: string }) {
  return unit && typeof value === "number"
    ? suggestMeasuredBound({ value, kind: unit === "%" ? "percent" : "duration" })
    : undefined;
}

/**
 * Operator to suggest for a picked value (the host may override). A number
 * with a unit is a measurement: it gets a bound ("is less than"), not
 * equality with one reading.
 */
export function suggestOperator(value: unknown, unit?: string): RuleOperator {
  const measured = measuredBound({ value, unit });
  if (measured) return measured.operator;
  if (value === null) return "isNull";
  if (typeof value === "boolean") return value ? "isTrue" : "isFalse";
  if (Array.isArray(value)) return value.length === 0 ? "isEmpty" : "isNotEmpty";
  if (typeof value === "object") return "exists";
  return "equals";
}

/**
 * The rule sentence the pick popover suggests when the host gives no
 * `describePick`, in the same words as every other rule sentence
 * (`ruleSentence`): `Status code is 503`, `Field data.ok is true`. A number
 * with a unit is a measurement and gets a headroom bound
 * (`Response time is less than 300 ms` for 120 ms), not equality with one
 * reading.
 */
export function defaultPickSentence({
  path,
  value,
  label,
  unit,
  suggestedOperator,
}: {
  path: string;
  value: unknown;
  label?: string;
  unit?: string;
  suggestedOperator?: RuleOperator;
}): string {
  const bound = measuredBound({ value, unit });
  const operator = suggestedOperator ?? suggestOperator(value, unit);
  const measured = bound && bound.operator === operator ? bound : undefined;
  const readable = readableJsonPath(path);
  return ruleSentence({
    label: label ?? (readable ? `field ${readable}` : "value"),
    operator,
    value: measured?.value ?? value,
    ...(unit ? { unit } : {}),
  });
}

/** Accessible name of a pickable value button. */
export function pickLabel({ path, value }: { path: string; value: unknown }): string {
  const type = typeWord(Array.isArray(value) ? "array" : value === null ? "null" : typeof value);
  const shown = typeof value === "string" ? JSON.stringify(value) : JSON.stringify(value) ?? String(value);
  const clipped = shown.length > 80 ? `${shown.slice(0, 79)}…` : shown;
  return `Add rule for ${path}, value ${clipped}, ${type ?? "value"}`;
}

const VERDICT_TEXT: Record<ResultVerdict, string> = {
  passed: "passed",
  degraded: "degraded",
  failed: "failed",
  transportFailure: "could not complete",
  error: "had a rule error",
};

/**
 * One-line verdict for simple pass/fail tests:
 * "Test passed in 312 ms", "Test failed at Connect: ECONNREFUSED ...".
 */
export function verdictSentence({
  result,
  subject = "Test",
}: {
  result: Pick<ResultEnvelope, "verdict" | "summary" | "durationMs" | "stage">;
  subject?: string;
}): string {
  const failedStep = result.stage?.steps.find((step) => step.status === "failed");
  const duration = result.durationMs === undefined ? "" : ` in ${measuredDuration(result.durationMs)}`;
  if (result.verdict === "passed") return `${subject} passed${duration}`;
  if (failedStep) {
    const detail = result.stage?.rawError ?? result.summary;
    return `${subject} failed at ${failedStep.label}: ${detail}`;
  }
  const verb = VERDICT_TEXT[result.verdict];
  return result.summary ? `${subject} ${verb}: ${result.summary}` : `${subject} ${verb}${duration}`;
}

/** Live-region announcement after a (re)run. */
export function verdictAnnouncement(result: ResultEnvelope): string {
  const counts = ruleCounts({ rules: result.rules, groups: result.groups });
  const failing = counts.fail + counts.error;
  const ruleText =
    result.rules && result.rules.length > 0
      ? `, ${failing} rule${failing === 1 ? "" : "s"} failing`
      : "";
  return `Result: ${RESULT_VERDICT_WORD[result.verdict].toLowerCase()}${ruleText}`;
}
