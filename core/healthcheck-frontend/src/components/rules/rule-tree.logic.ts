/**
 * Pure structural editing of an authored assertion set (model v2): the top
 * level is "All of", an item is a rule or a group (All of / Any of / None of)
 * whose members are rules, ONE nesting level. Every operation returns a new
 * array and keeps ids unique within the set. See `rule-tree.logic.test.ts`.
 */
import {
  MAX_RULES_PER_GROUP,
  MAX_RULES_PER_SET,
  type AssertionGroupInputSchema,
  type AssertionRuleInputSchema,
  type AssertionSetInputSchema,
  type GroupMemberRuleInputSchema,
  type GroupMode,
  type RuleSeverity,
} from "@checkstack/common";
import type { z } from "zod";

/** One authored item (rule or group) of a collector entry's assertion set. */
export type AssertionItemInput = z.infer<typeof AssertionSetInputSchema>[number];
/** A top-level rule as authored (carries its own severity). */
export type RuleInput = z.infer<typeof AssertionRuleInputSchema>;
/** A group as authored. */
export type GroupInput = z.infer<typeof AssertionGroupInputSchema>;
/** A rule inside a group (the group's severity applies). */
export type MemberInput = z.infer<typeof GroupMemberRuleInputSchema>;
/** Either kind of rule, as the row editor sees it. */
export type AnyRuleInput = RuleInput | MemberInput;

export function isGroupInput(item: AssertionItemInput): item is GroupInput {
  return "kind" in item && item.kind === "group";
}

/** Where a rule or group sits: a top-level item, or a member of the group at `index`. */
export interface RuleLocation {
  index: number;
  member?: number;
}

/** Stable string key of a location ("3" or "3.1"), used to index issues and verdicts. */
export function locationKey({ index, member }: RuleLocation): string {
  return member === undefined ? `${index}` : `${index}.${member}`;
}

/** Every id used in the set (items and group members). */
export function collectIds(items: ReadonlyArray<AssertionItemInput>): Set<string> {
  const used = new Set<string>();
  for (const item of items) {
    if (item.id) used.add(item.id);
    if (isGroupInput(item)) for (const rule of item.rules) if (rule.id) used.add(rule.id);
  }
  return used;
}

/** A fresh id (`rule-3`, `group-2`) not used anywhere in the set (nor in `reserved`). */
export function uniqueId({
  items,
  prefix,
  reserved,
}: {
  items: ReadonlyArray<AssertionItemInput>;
  prefix: "rule" | "group";
  reserved?: ReadonlySet<string>;
}): string {
  const used = collectIds(items);
  let n = 1;
  while (used.has(`${prefix}-${n}`) || reserved?.has(`${prefix}-${n}`)) n += 1;
  return `${prefix}-${n}`;
}

/**
 * Give every item and member without an id one (legacy rules stored before
 * ids existed), so rows have stable keys before any structural edit.
 * Returns the same array when nothing was missing.
 */
export function ensureIds(items: ReadonlyArray<AssertionItemInput>): AssertionItemInput[] {
  let missing = false;
  for (const item of items) {
    if (!item.id) missing = true;
    if (isGroupInput(item) && item.rules.some((rule) => !rule.id)) missing = true;
  }
  if (!missing) return [...items];
  const reserved = new Set<string>();
  const claim = (prefix: "rule" | "group") => {
    const id = uniqueId({ items, prefix, reserved });
    reserved.add(id);
    return id;
  };
  return items.map((item) => {
    if (isGroupInput(item)) {
      return {
        ...item,
        id: item.id ?? claim("group"),
        rules: item.rules.map((rule) => (rule.id ? rule : { ...rule, id: claim("rule") })),
      };
    }
    return item.id ? item : { ...item, id: claim("rule") };
  });
}

/** Read the rule at a location (undefined for a group location or a gap). */
export function ruleAt({
  items,
  location,
}: {
  items: ReadonlyArray<AssertionItemInput>;
  location: RuleLocation;
}): AnyRuleInput | undefined {
  const item = items[location.index];
  if (!item) return undefined;
  if (location.member === undefined) return isGroupInput(item) ? undefined : item;
  return isGroupInput(item) ? item.rules[location.member] : undefined;
}

/** Find a rule or group by id. */
export function locate({
  items,
  id,
}: {
  items: ReadonlyArray<AssertionItemInput>;
  id: string;
}): RuleLocation | undefined {
  for (const [index, item] of items.entries()) {
    if (item.id === id) return { index };
    if (isGroupInput(item)) {
      const member = item.rules.findIndex((rule) => rule.id === id);
      if (member !== -1) return { index, member };
    }
  }
  return undefined;
}

/** Whether another top-level item (rule or group) may be added. */
export function canAddItem(items: ReadonlyArray<AssertionItemInput>): boolean {
  return items.length < MAX_RULES_PER_SET;
}

/** Whether another member may be added to the group at `index`. */
export function canAddMember({
  items,
  index,
}: {
  items: ReadonlyArray<AssertionItemInput>;
  index: number;
}): boolean {
  const item = items[index];
  return item !== undefined && isGroupInput(item) && item.rules.length < MAX_RULES_PER_GROUP;
}

/** Strip a top-level rule's severity: group members inherit the group's. */
function toMember(rule: AnyRuleInput): MemberInput {
  if ("severity" in rule) {
    const { severity: _severity, ...member } = rule;
    return member;
  }
  return rule;
}

/** Append a top-level rule (no-op at the set limit). */
export function appendRule({
  items,
  rule,
}: {
  items: ReadonlyArray<AssertionItemInput>;
  rule: RuleInput;
}): AssertionItemInput[] {
  if (!canAddItem(items)) return [...items];
  return [...items, rule];
}

/** Append a member to the group at `index` (no-op at the group limit). */
export function appendMember({
  items,
  index,
  rule,
}: {
  items: ReadonlyArray<AssertionItemInput>;
  index: number;
  rule: AnyRuleInput;
}): AssertionItemInput[] {
  if (!canAddMember({ items, index })) return [...items];
  return items.map((item, position) =>
    position === index && isGroupInput(item) ? { ...item, rules: [...item.rules, toMember(rule)] } : item,
  );
}

/** Append a new group holding `rule` as its first member. */
export function appendGroup({
  items,
  rule,
  mode = "any",
}: {
  items: ReadonlyArray<AssertionItemInput>;
  rule: AnyRuleInput;
  mode?: GroupMode;
}): AssertionItemInput[] {
  if (!canAddItem(items)) return [...items];
  const group: GroupInput = {
    kind: "group",
    id: uniqueId({ items, prefix: "group" }),
    mode,
    severity: "unhealthy",
    rules: [toMember(rule)],
  };
  return [...items, group];
}

/** Replace the rule at a location. A member keeps no severity of its own. */
export function replaceRule({
  items,
  location,
  rule,
}: {
  items: ReadonlyArray<AssertionItemInput>;
  location: RuleLocation;
  rule: AnyRuleInput;
}): AssertionItemInput[] {
  return items.map((item, position) => {
    if (position !== location.index) return item;
    if (location.member === undefined) return isGroupInput(item) ? item : rule;
    if (!isGroupInput(item)) return item;
    return {
      ...item,
      rules: item.rules.map((member, memberIndex) => (memberIndex === location.member ? toMember(rule) : member)),
    };
  });
}

/** Patch the group at `index` (mode, label, severity). */
export function updateGroup({
  items,
  index,
  patch,
}: {
  items: ReadonlyArray<AssertionItemInput>;
  index: number;
  patch: Partial<Pick<GroupInput, "mode" | "label" | "severity">>;
}): AssertionItemInput[] {
  return items.map((item, position) => {
    if (position !== index || !isGroupInput(item)) return item;
    const next: GroupInput = { ...item, ...patch };
    if (patch.label !== undefined && patch.label.trim() === "") delete next.label;
    return next;
  });
}

/**
 * Remove a rule or a whole group. Removing the last member of a group removes
 * the group (a group holds at least one rule).
 */
export function removeAt({
  items,
  location,
}: {
  items: ReadonlyArray<AssertionItemInput>;
  location: RuleLocation;
}): AssertionItemInput[] {
  if (location.member === undefined) return items.filter((_, position) => position !== location.index);
  const item = items[location.index];
  if (!item || !isGroupInput(item)) return [...items];
  if (item.rules.length <= 1) return items.filter((_, position) => position !== location.index);
  return items.map((candidate, position) =>
    position === location.index && isGroupInput(candidate)
      ? { ...candidate, rules: candidate.rules.filter((_, memberIndex) => memberIndex !== location.member) }
      : candidate,
  );
}

/**
 * Duplicate a rule (inserted right after it, in the same place) or a group
 * (with fresh ids for the group and every member). Returns the new array and
 * the new item's location. No-op at the limits.
 */
export function duplicateAt({
  items,
  location,
}: {
  items: ReadonlyArray<AssertionItemInput>;
  location: RuleLocation;
}): { items: AssertionItemInput[]; location: RuleLocation } {
  const item = items[location.index];
  if (!item) return { items: [...items], location };
  if (location.member !== undefined) {
    if (!isGroupInput(item) || !canAddMember({ items, index: location.index })) return { items: [...items], location };
    const source = item.rules[location.member];
    if (!source) return { items: [...items], location };
    const copy: MemberInput = { ...source, id: uniqueId({ items, prefix: "rule" }) };
    const rules = [...item.rules];
    rules.splice(location.member + 1, 0, copy);
    const next = items.map((candidate, position) => (position === location.index ? { ...item, rules } : candidate));
    return { items: next, location: { index: location.index, member: location.member + 1 } };
  }
  if (!canAddItem(items)) return { items: [...items], location };
  let copy: AssertionItemInput;
  if (isGroupInput(item)) {
    const reserved = new Set<string>();
    const claim = (prefix: "rule" | "group") => {
      const id = uniqueId({ items, prefix, reserved });
      reserved.add(id);
      return id;
    };
    copy = { ...item, id: claim("group"), rules: item.rules.map((rule) => ({ ...rule, id: claim("rule") })) };
  } else {
    copy = { ...item, id: uniqueId({ items, prefix: "rule" }) };
  }
  const next = [...items];
  next.splice(location.index + 1, 0, copy);
  return { items: next, location: { index: location.index + 1 } };
}

/**
 * Move a rule or group one step up or down. A top-level item swaps with its
 * neighbour (a rule never enters a group by moving; use {@link moveIntoGroup}).
 * A member moves within its group; moving the first member up (or the last
 * down) takes it out of the group, right before (after) it, with the group's
 * severity. Returns the new array and the moved item's new location.
 */
export function moveStep({
  items,
  location,
  direction,
}: {
  items: ReadonlyArray<AssertionItemInput>;
  location: RuleLocation;
  direction: "up" | "down";
}): { items: AssertionItemInput[]; location: RuleLocation } {
  const delta = direction === "up" ? -1 : 1;
  if (location.member === undefined) {
    const target = location.index + delta;
    if (target < 0 || target >= items.length) return { items: [...items], location };
    const next = [...items];
    const [moved] = next.splice(location.index, 1);
    next.splice(target, 0, moved!);
    return { items: next, location: { index: target } };
  }
  const group = items[location.index];
  if (!group || !isGroupInput(group)) return { items: [...items], location };
  const target = location.member + delta;
  if (target < 0 || target >= group.rules.length) {
    return moveOutOfGroup({ items, location, placement: direction === "up" ? "before" : "after" });
  }
  const rules = [...group.rules];
  const [moved] = rules.splice(location.member, 1);
  rules.splice(target, 0, moved!);
  const next = items.map((item, position) => (position === location.index ? { ...group, rules } : item));
  return { items: next, location: { index: location.index, member: target } };
}

/**
 * Take a member out of its group as a top-level rule (with the group's
 * severity, so a failure still has the same effect). A group left empty is
 * removed.
 */
export function moveOutOfGroup({
  items,
  location,
  placement = "after",
}: {
  items: ReadonlyArray<AssertionItemInput>;
  location: RuleLocation;
  placement?: "before" | "after";
}): { items: AssertionItemInput[]; location: RuleLocation } {
  const group = items[location.index];
  if (location.member === undefined || !group || !isGroupInput(group) || !canAddItem(items)) {
    return { items: [...items], location };
  }
  const member = group.rules[location.member];
  if (!member) return { items: [...items], location };
  const severity: RuleSeverity = group.severity ?? "unhealthy";
  const rule: RuleInput = { ...member, severity };
  const remaining = group.rules.filter((_, memberIndex) => memberIndex !== location.member);
  const next = [...items];
  if (remaining.length === 0) {
    next.splice(location.index, 1, rule);
    return { items: next, location: { index: location.index } };
  }
  next[location.index] = { ...group, rules: remaining };
  const insertAt = placement === "before" ? location.index : location.index + 1;
  next.splice(insertAt, 0, rule);
  return { items: next, location: { index: insertAt } };
}

/**
 * Move a top-level rule into the group at `groupIndex` (appended last). The
 * rule's own severity is dropped: members inherit the group's.
 */
export function moveIntoGroup({
  items,
  index,
  groupIndex,
}: {
  items: ReadonlyArray<AssertionItemInput>;
  index: number;
  groupIndex: number;
}): { items: AssertionItemInput[]; location: RuleLocation } {
  const rule = items[index];
  const group = items[groupIndex];
  if (!rule || isGroupInput(rule) || !group || !isGroupInput(group) || !canAddMember({ items, index: groupIndex })) {
    return { items: [...items], location: { index } };
  }
  const next = items
    .map((item, position) => (position === groupIndex && isGroupInput(item) ? { ...item, rules: [...item.rules, toMember(rule)] } : item))
    .filter((_, position) => position !== index);
  const newGroupIndex = groupIndex > index ? groupIndex - 1 : groupIndex;
  return { items: next, location: { index: newGroupIndex, member: group.rules.length } };
}

/** Groups a top-level rule could move into (index + display name). */
export function groupTargets({
  items,
}: {
  items: ReadonlyArray<AssertionItemInput>;
}): Array<{ index: number; name: string }> {
  const out: Array<{ index: number; name: string }> = [];
  for (const [index, item] of items.entries()) {
    if (!isGroupInput(item) || item.rules.length >= MAX_RULES_PER_GROUP) continue;
    out.push({ index, name: item.label?.trim() || `${GROUP_MODE_LABELS[item.mode]} group ${out.length + 1}` });
  }
  return out;
}

export const GROUP_MODE_LABELS: Record<GroupMode, string> = {
  all: "All of",
  any: "Any of",
  none: "None of",
};

/** What each group mode means, for the mode picker. */
export const GROUP_MODE_HINTS: Record<GroupMode, string> = {
  all: "every rule must hold",
  any: "at least one rule must hold",
  none: "no rule may hold",
};

/** Number of rules in the set (group members counted). */
export function countRules(items: ReadonlyArray<AssertionItemInput>): number {
  let count = 0;
  for (const item of items) count += isGroupInput(item) ? item.rules.length : 1;
  return count;
}
