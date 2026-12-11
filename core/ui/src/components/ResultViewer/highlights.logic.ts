/**
 * From rule outcomes to in-place highlights, rule ordering, pick suggestions
 * and the plain-language verdict line.
 */
import type {
  ResultEnvelope,
  ResultGroupOutcome,
  ResultRuleOutcome,
  ResultVerdict,
  RuleOperator,
} from "@checkstack/common";
import { formatDuration } from "./format.logic";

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

/** Counts by state for the panel header. */
export function ruleCounts(rules: ReadonlyArray<ResultRuleOutcome> | undefined): Record<
  ResultRuleOutcome["state"],
  number
> {
  const counts = { pass: 0, fail: 0, error: 0, skipped: 0 };
  for (const rule of rules ?? []) counts[rule.state] += 1;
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

/** Display the expected value of a rule with its type. */
export function formatExpectedValue(value: ResultRuleOutcome["value"]): string {
  if (value === undefined) return "";
  if (typeof value === "string") return JSON.stringify(value);
  return String(value);
}

/** Operator to suggest for a picked value (the host may override). */
export function suggestOperator(value: unknown): RuleOperator {
  if (value === null) return "isNull";
  if (typeof value === "boolean") return value ? "isTrue" : "isFalse";
  if (Array.isArray(value)) return value.length === 0 ? "isEmpty" : "isNotEmpty";
  if (typeof value === "object") return "exists";
  return "equals";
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
  error: "errored",
};

/** Verdict label for the pill ("Passed", "Transport failure", ...). */
export const VERDICT_LABELS: Record<ResultVerdict, string> = {
  passed: "Passed",
  degraded: "Degraded",
  failed: "Failed",
  transportFailure: "Transport failure",
  error: "Error",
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
  const duration = result.durationMs === undefined ? "" : ` in ${formatDuration(result.durationMs)}`;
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
  const counts = ruleCounts(result.rules);
  const failing = counts.fail + counts.error;
  const ruleText =
    result.rules && result.rules.length > 0
      ? `, ${failing} rule${failing === 1 ? "" : "s"} failing`
      : "";
  return `Result: ${VERDICT_LABELS[result.verdict].toLowerCase()}${ruleText}`;
}
