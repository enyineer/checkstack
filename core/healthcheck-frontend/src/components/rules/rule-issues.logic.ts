/**
 * Inline validation of the rule editor: the issues come from
 * `validateAssertionSet` (the same rules the server enforces on save), mapped
 * to the row and control they belong to, plus the timing of when an issue is
 * shown (critic-3): nothing red while typing on a fresh form, a format error
 * (JSONPath, pattern, number) once its control was left, and every issue once
 * the first Save or Test was attempted, then live. See
 * `rule-issues.logic.test.ts`.
 */
import {
  validateAssertionSet,
  type AssertableFieldDto,
  type AssertionGroup,
  type AssertionItem,
  type AssertionSet,
  type GroupMemberRule,
  requiredMessage,
} from "@checkstack/common";
import {
  isGroupInput,
  locationKey,
  type AnyRuleInput,
  type AssertionItemInput,
  type RuleLocation,
} from "./rule-tree.logic";

/** A control of a rule row an issue can point at. */
export type RuleControl =
  | "field"
  | "jsonPath"
  | "operator"
  | "value"
  | "match"
  | "index"
  | "expectedType"
  | "id"
  | "rules";

const CONTROLS: ReadonlySet<string> = new Set<RuleControl>([
  "field",
  "jsonPath",
  "operator",
  "value",
  "match",
  "index",
  "expectedType",
  "id",
  "rules",
]);

export interface RuleIssue {
  location: RuleLocation;
  /** `locationKey(location)`. */
  key: string;
  control: RuleControl;
  message: string;
}

/** Fallback id for an item without one (only used to validate / evaluate). */
export function draftIdOf({ location }: { location: RuleLocation }): string {
  return `draft-${locationKey(location).replace(".", "-")}`;
}

function checkableRule({
  rule,
  location,
}: {
  rule: AnyRuleInput;
  location: RuleLocation;
}): GroupMemberRule {
  return {
    ...rule,
    id: rule.id ?? draftIdOf({ location }),
    expectedType: rule.expectedType ?? "any",
    optional: rule.optional ?? false,
  };
}

/**
 * The authored set in stored shape (ids and defaults filled), for the shared
 * validator and evaluator. Pure mapping: nothing is parsed away.
 */
export function toCheckableSet(items: ReadonlyArray<AssertionItemInput>): AssertionSet {
  return items.map((item, index): AssertionItem => {
    if (isGroupInput(item)) {
      const group: AssertionGroup = {
        kind: "group",
        id: item.id ?? draftIdOf({ location: { index } }),
        mode: item.mode,
        ...(item.label ? { label: item.label } : {}),
        severity: item.severity ?? "unhealthy",
        rules: item.rules.map((rule, member) => checkableRule({ rule, location: { index, member } })),
      };
      return group;
    }
    return {
      ...checkableRule({ rule: item, location: { index } }),
      severity: item.severity ?? "unhealthy",
    };
  });
}

function locationOfPath(path: ReadonlyArray<string | number>): { location: RuleLocation; control: RuleControl } | undefined {
  const [index, second, member, fourth] = path;
  if (typeof index !== "number") return undefined;
  if (second === "rules" && typeof member === "number") {
    const control = typeof fourth === "string" && CONTROLS.has(fourth) ? (fourth as RuleControl) : "field";
    return { location: { index, member }, control };
  }
  const control = typeof second === "string" && CONTROLS.has(second) ? (second as RuleControl) : "field";
  return { location: { index }, control };
}

/** Every issue of the set, mapped to its row and control. */
export function collectRuleIssues({
  items,
  assertable,
}: {
  items: ReadonlyArray<AssertionItemInput>;
  assertable: ReadonlyArray<AssertableFieldDto>;
}): RuleIssue[] {
  const out: RuleIssue[] = [];
  const push = (location: RuleLocation, control: RuleControl, message: string) => {
    out.push({ location, key: locationKey(location), control, message });
  };
  // An empty field is "pick a field", not "'' is not a field this check reports".
  const emptyField = new Set<string>();
  for (const [index, item] of items.entries()) {
    if (isGroupInput(item)) {
      if (item.rules.length === 0) push({ index }, "rules", "Add at least one rule to this group.");
      for (const [member, rule] of item.rules.entries()) {
        if (rule.field.trim() === "") {
          emptyField.add(locationKey({ index, member }));
          push({ index, member }, "field", requiredMessage({ field: "field to check", verb: "choose" }));
        }
      }
    } else if (item.field.trim() === "") {
      emptyField.add(locationKey({ index }));
      push({ index }, "field", requiredMessage({ field: "field to check", verb: "choose" }));
    }
  }
  const issues = validateAssertionSet({ set: toCheckableSet(items), assertable });
  for (const issue of issues) {
    const mapped = locationOfPath(issue.path);
    if (!mapped) continue;
    if (mapped.control === "field" && emptyField.has(locationKey(mapped.location))) continue;
    push(mapped.location, mapped.control, issue.message);
  }
  return out;
}

/** Whether the control holds typed input (so its format can be judged on blur). */
export function controlHasInput({
  rule,
  control,
}: {
  rule: AnyRuleInput | undefined;
  control: RuleControl;
}): boolean {
  if (!rule) return false;
  switch (control) {
    case "jsonPath": {
      return (rule.jsonPath ?? "").trim() !== "";
    }
    case "value": {
      return rule.value !== undefined && rule.value !== "";
    }
    case "index": {
      return rule.index !== undefined;
    }
    default: {
      return false;
    }
  }
}

/**
 * Key of a blurred control: `"<rule id>:<control>"`. Keyed by the rule's id
 * (not its position) so a moved rule keeps its "already visited" state.
 */
export function blurKey({ ruleId, control }: { ruleId: string; control: RuleControl }): string {
  return `${ruleId}:${control}`;
}

/**
 * Whether an issue is shown now. After the first Save / Test attempt every
 * issue shows (live). Before it, only a FORMAT error does: one about what was
 * typed into a control the user already left. A missing value never shows
 * early.
 *
 * A FRESH row (added after the latest Save / Test attempt) follows the
 * fresh-form timing even when `showAllIssues` is on: a rule just added with
 * "Add rule" / "Add group" is not red before the user had a chance to fill
 * it in. The next attempt reveals it.
 */
export function isIssueVisible({
  issue,
  rule,
  showAllIssues,
  blurred,
  fresh = false,
}: {
  issue: RuleIssue;
  rule: AnyRuleInput | undefined;
  showAllIssues: boolean;
  blurred: ReadonlySet<string>;
  /** The row was added after the latest Save / Test attempt. */
  fresh?: boolean;
}): boolean {
  if (showAllIssues && !fresh) return true;
  const ruleId = rule?.id ?? draftIdOf({ location: issue.location });
  if (!blurred.has(blurKey({ ruleId, control: issue.control }))) return false;
  return controlHasInput({ rule, control: issue.control });
}

/** Issues grouped by row key, then control (first message per control). */
export function indexIssues(issues: ReadonlyArray<RuleIssue>): Map<string, Map<RuleControl, string>> {
  const byRow = new Map<string, Map<RuleControl, string>>();
  for (const issue of issues) {
    const row = byRow.get(issue.key) ?? new Map<RuleControl, string>();
    if (!row.has(issue.control)) row.set(issue.control, issue.message);
    byRow.set(issue.key, row);
  }
  return byRow;
}

function sameness(rule: AnyRuleInput): string {
  const path = rule.jsonPath?.trim();
  return JSON.stringify([
    rule.field,
    path || null,
    rule.operator,
    rule.value === undefined ? null : rule.value,
    rule.match ?? null,
    rule.match === "index" ? (rule.index ?? null) : null,
    rule.expectedType ?? "any",
  ]);
}

/**
 * Rows (location keys) that repeat an EARLIER rule at the same level (the
 * top level, or the same group): they add nothing, so the editor says so.
 * A hint, not an issue: saving is still allowed.
 */
export function duplicateRuleKeys(items: ReadonlyArray<AssertionItemInput>): Set<string> {
  const duplicates = new Set<string>();
  const top = new Set<string>();
  for (const [index, item] of items.entries()) {
    if (isGroupInput(item)) {
      const inGroup = new Set<string>();
      for (const [member, rule] of item.rules.entries()) {
        const key = sameness(rule);
        if (inGroup.has(key)) duplicates.add(locationKey({ index, member }));
        inGroup.add(key);
      }
      continue;
    }
    const key = sameness(item);
    if (top.has(key)) duplicates.add(locationKey({ index }));
    top.add(key);
  }
  return duplicates;
}
