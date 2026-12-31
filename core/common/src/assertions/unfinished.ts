/**
 * Unfinished rules and human rule names.
 *
 * "Add group" seeds a rule with no expected value so the user can finish it,
 * often by picking a value from a test result. Testing must not refuse the
 * whole draft for that rule (UX re-check N4): a test run skips unfinished
 * rules and says which, and every rule issue names the rule in words
 * ("Rule 1 in group "Any of""), never as an internal path.
 */
import {
  isValuelessOperator,
  type AssertionSetInput,
  type GroupMode,
  type RuleMatchMode,
  type RuleOperator,
} from "./model";

/** The group mode as the editor shows it ("Any of these"). */
export const GROUP_MODE_WORD: Readonly<Record<GroupMode, string>> = {
  all: "All of",
  any: "Any of",
  none: "None of",
};

type AuthoredItem = AssertionSetInput[number];

interface RuleShape {
  operator: RuleOperator;
  value?: unknown;
  match?: RuleMatchMode;
  index?: number;
}

/** What an unfinished rule still needs, or null when it is complete enough to run. */
export function unfinishedReason({ rule }: { rule: RuleShape }): string | null {
  if (rule.match === "index" && rule.index === undefined) return "enter the item index";
  if (isValuelessOperator(rule.operator)) return null;
  if (rule.value === undefined) return "enter the expected value";
  return null;
}

function isGroupItem(
  item: AuthoredItem,
): item is Extract<AuthoredItem, { kind: "group" }> {
  return "kind" in item && item.kind === "group";
}

/**
 * "Rule 2", "Rule 1 in group "Any of"" or "Rule 1 in group "Latency"" for a
 * path into an assertion set (`[0]`, `[1, "rules", 0, "value"]`). Null when the
 * path does not point at a rule or group of `items`.
 */
export function describeRulePath({
  items,
  path,
}: {
  items: AssertionSetInput;
  path: ReadonlyArray<string | number>;
}): string | null {
  const [top, rulesKey, member] = path;
  if (typeof top !== "number") return null;
  const item = items[top];
  if (!item) return null;
  if (!isGroupItem(item)) return `Rule ${top + 1}`;
  const groupName = `group "${item.label?.trim() || GROUP_MODE_WORD[item.mode]}"`;
  if (rulesKey === "rules" && typeof member === "number") {
    return `Rule ${member + 1} in ${groupName}`;
  }
  return `The ${groupName}`;
}

export interface SkippedRule {
  /** Path of the rule inside the assertion set. */
  path: Array<string | number>;
  /** "Rule 1 in group "Any of": enter the expected value". */
  message: string;
}

/**
 * Drop the unfinished rules of an authored set for a TEST run (never for a
 * save). A group left with no rule is dropped too. Returns what was skipped, in
 * words, so the caller can say so.
 */
export function withoutUnfinishedRules({
  items,
}: {
  items: AssertionSetInput;
}): { items: AssertionSetInput; skipped: SkippedRule[] } {
  const skipped: SkippedRule[] = [];
  const kept: AssertionSetInput = [];
  for (const [index, item] of items.entries()) {
    if (!isGroupItem(item)) {
      const reason = unfinishedReason({ rule: item });
      if (reason === null) kept.push(item);
      else skipped.push({ path: [index], message: `Rule ${index + 1}: ${reason}` });
      continue;
    }
    const rules = item.rules.filter((rule, memberIndex) => {
      const reason = unfinishedReason({ rule });
      if (reason === null) return true;
      const path = [index, "rules", memberIndex];
      skipped.push({ path, message: `${describeRulePath({ items, path })}: ${reason}` });
      return false;
    });
    if (rules.length > 0) kept.push({ ...item, rules });
  }
  return { items: kept, skipped };
}
