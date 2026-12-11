import { describe, expect, it } from "bun:test";
import { MAX_RULES_PER_GROUP, MAX_RULES_PER_SET } from "@checkstack/common";
import {
  appendGroup,
  appendMember,
  appendRule,
  canAddItem,
  collectIds,
  countRules,
  duplicateAt,
  ensureIds,
  groupTargets,
  locate,
  locationKey,
  moveIntoGroup,
  moveOutOfGroup,
  moveStep,
  removeAt,
  replaceRule,
  ruleAt,
  uniqueId,
  updateGroup,
  type AssertionItemInput,
  type GroupInput,
} from "./rule-tree.logic";

const r = (id: string, extra: Record<string, unknown> = {}): AssertionItemInput => ({
  id,
  field: "statusCode",
  operator: "equals",
  value: 200,
  ...extra,
});
const g = (id: string, members: string[], extra: Partial<GroupInput> = {}): GroupInput => ({
  kind: "group",
  id,
  mode: "any",
  severity: "degraded",
  rules: members.map((member) => ({ id: member, field: "statusCode", operator: "equals", value: 200 })),
  ...extra,
});
const ids = (items: ReadonlyArray<AssertionItemInput>) =>
  items.map((item) => ("kind" in item ? `${item.id}[${item.rules.map((rule) => rule.id).join(",")}]` : item.id));

describe("ids", () => {
  it("generates ids unused anywhere in the set, group members included", () => {
    const items = [r("rule-1"), g("group-1", ["rule-2"])];
    expect(uniqueId({ items, prefix: "rule" })).toBe("rule-3");
    expect(uniqueId({ items, prefix: "group" })).toBe("group-2");
    expect(uniqueId({ items, prefix: "rule", reserved: new Set(["rule-3"]) })).toBe("rule-4");
    expect([...collectIds(items)]).toEqual(["rule-1", "group-1", "rule-2"]);
  });

  it("fills missing ids (legacy rules) without touching existing ones", () => {
    const legacy: AssertionItemInput[] = [
      { field: "statusCode", operator: "equals", value: 200 },
      r("rule-1"),
      { kind: "group", mode: "all", rules: [{ field: "body", operator: "exists" }] },
    ];
    const filled = ensureIds(legacy);
    const all = [...collectIds(filled)];
    expect(all).toHaveLength(4);
    expect(new Set(all).size).toBe(4);
    expect(filled[1]).toBe(legacy[1]!);
  });

  it("locates rules and groups by id and keys locations", () => {
    const items = [r("a"), g("g", ["b", "c"])];
    expect(locate({ items, id: "c" })).toEqual({ index: 1, member: 1 });
    expect(locate({ items, id: "g" })).toEqual({ index: 1 });
    expect(locate({ items, id: "zzz" })).toBeUndefined();
    expect(locationKey({ index: 1, member: 1 })).toBe("1.1");
    expect(ruleAt({ items, location: { index: 1 } })).toBeUndefined();
    expect(ruleAt({ items, location: { index: 1, member: 0 } })?.id).toBe("b");
  });
});

describe("adding", () => {
  it("appends rules, members and groups; members never carry a severity", () => {
    let items: AssertionItemInput[] = [r("a")];
    items = appendGroup({ items, rule: { id: "b", field: "x", operator: "exists", severity: "degraded" } });
    expect(ids(items)).toEqual(["a", "group-1[b]"]);
    const group = items[1] as GroupInput;
    expect(group.mode).toBe("any");
    expect("severity" in group.rules[0]!).toBe(false);
    items = appendMember({ items, index: 1, rule: { id: "c", field: "x", operator: "exists" } });
    expect(ids(items)).toEqual(["a", "group-1[b,c]"]);
    items = appendRule({ items, rule: { id: "d", field: "x", operator: "exists" } });
    expect(countRules(items)).toBe(4);
  });

  it("respects the set and group limits", () => {
    const full = Array.from({ length: MAX_RULES_PER_SET }, (_, index) => r(`r${index}`));
    expect(canAddItem(full)).toBe(false);
    expect(appendRule({ items: full, rule: { id: "x", field: "a", operator: "exists" } })).toHaveLength(MAX_RULES_PER_SET);
    const bigGroup = g("g", Array.from({ length: MAX_RULES_PER_GROUP }, (_, index) => `m${index}`));
    const after = appendMember({ items: [bigGroup], index: 0, rule: { id: "x", field: "a", operator: "exists" } });
    expect((after[0] as GroupInput).rules).toHaveLength(MAX_RULES_PER_GROUP);
    expect(groupTargets({ items: [bigGroup] })).toEqual([]);
  });
});

describe("editing", () => {
  it("replaces a top-level rule and a member (dropping a member's severity)", () => {
    const items = [r("a"), g("g", ["b"])];
    const top = replaceRule({ items, location: { index: 0 }, rule: { id: "a", field: "x", operator: "exists" } });
    expect(top[0]).toEqual({ id: "a", field: "x", operator: "exists" });
    const member = replaceRule({
      items,
      location: { index: 1, member: 0 },
      rule: { id: "b", field: "x", operator: "exists", severity: "degraded" },
    });
    expect((member[1] as GroupInput).rules[0]).toEqual({ id: "b", field: "x", operator: "exists" });
  });

  it("updates group mode, severity and label (an empty label is removed)", () => {
    const items = [g("g", ["b"], { label: "Old" })];
    const next = updateGroup({ items, index: 0, patch: { mode: "none", severity: "unhealthy", label: " " } });
    expect(next[0]).toMatchObject({ mode: "none", severity: "unhealthy" });
    expect("label" in next[0]!).toBe(false);
  });

  it("removes rules and groups; the last member takes its group with it", () => {
    const items = [r("a"), g("g", ["b", "c"]), g("h", ["d"])];
    expect(ids(removeAt({ items, location: { index: 0 } }))).toEqual(["g[b,c]", "h[d]"]);
    expect(ids(removeAt({ items, location: { index: 1, member: 0 } }))).toEqual(["a", "g[c]", "h[d]"]);
    expect(ids(removeAt({ items, location: { index: 2, member: 0 } }))).toEqual(["a", "g[b,c]"]);
  });

  it("duplicates rules and groups with fresh unique ids right after the source", () => {
    const items = [r("rule-1"), g("group-1", ["rule-2"])];
    const rule = duplicateAt({ items, location: { index: 0 } });
    expect(ids(rule.items)).toEqual(["rule-1", "rule-3", "group-1[rule-2]"]);
    expect(rule.location).toEqual({ index: 1 });
    const member = duplicateAt({ items, location: { index: 1, member: 0 } });
    expect(ids(member.items)).toEqual(["rule-1", "group-1[rule-2,rule-3]"]);
    expect(member.location).toEqual({ index: 1, member: 1 });
    const group = duplicateAt({ items, location: { index: 1 } });
    expect(ids(group.items)).toEqual(["rule-1", "group-1[rule-2]", "group-2[rule-3]"]);
    expect(new Set(collectIds(group.items)).size).toBe(5);
  });
});

describe("moving", () => {
  it("swaps top-level items and stops at the edges", () => {
    const items = [r("a"), g("g", ["b"]), r("c")];
    const down = moveStep({ items, location: { index: 0 }, direction: "down" });
    expect(ids(down.items)).toEqual(["g[b]", "a", "c"]);
    expect(down.location).toEqual({ index: 1 });
    const edge = moveStep({ items, location: { index: 0 }, direction: "up" });
    expect(ids(edge.items)).toEqual(ids(items));
    expect(edge.location).toEqual({ index: 0 });
  });

  it("reorders members within a group", () => {
    const items = [g("g", ["a", "b", "c"])];
    const moved = moveStep({ items, location: { index: 0, member: 1 }, direction: "down" });
    expect(ids(moved.items)).toEqual(["g[a,c,b]"]);
    expect(moved.location).toEqual({ index: 0, member: 2 });
  });

  it("moves the first member up out of its group, with the group's severity", () => {
    const items = [r("x"), g("g", ["a", "b"])];
    const moved = moveStep({ items, location: { index: 1, member: 0 }, direction: "up" });
    expect(ids(moved.items)).toEqual(["x", "a", "g[b]"]);
    expect(moved.location).toEqual({ index: 1 });
    expect(moved.items[1]).toMatchObject({ id: "a", severity: "degraded" });
  });

  it("moves the last member down out of its group; an emptied group disappears", () => {
    const items = [g("g", ["a"]), r("x")];
    const moved = moveStep({ items, location: { index: 0, member: 0 }, direction: "down" });
    expect(ids(moved.items)).toEqual(["a", "x"]);
    expect(moved.location).toEqual({ index: 0 });
    const out = moveOutOfGroup({ items: [g("g", ["a", "b"])], location: { index: 0, member: 0 } });
    expect(ids(out.items)).toEqual(["g[b]", "a"]);
    expect(out.location).toEqual({ index: 1 });
  });

  it("moves a top-level rule into a group (dropping its severity) from either side", () => {
    const items = [r("a", { severity: "degraded" }), g("g", ["b"]), r("c")];
    const fromAbove = moveIntoGroup({ items, index: 0, groupIndex: 1 });
    expect(ids(fromAbove.items)).toEqual(["g[b,a]", "c"]);
    expect(fromAbove.location).toEqual({ index: 0, member: 1 });
    expect("severity" in (fromAbove.items[0] as GroupInput).rules[1]!).toBe(false);
    const fromBelow = moveIntoGroup({ items, index: 2, groupIndex: 1 });
    expect(ids(fromBelow.items)).toEqual(["a", "g[b,c]"]);
    expect(fromBelow.location).toEqual({ index: 1, member: 1 });
  });

  it("never nests a group in a group", () => {
    const items = [g("g", ["a"]), g("h", ["b"])];
    const moved = moveIntoGroup({ items, index: 0, groupIndex: 1 });
    expect(ids(moved.items)).toEqual(ids(items));
  });

  it("names move targets by label, or by mode and number", () => {
    const items = [g("g", ["a"], { label: "Fallbacks" }), r("x"), g("h", ["b"], { mode: "none" })];
    expect(groupTargets({ items })).toEqual([
      { index: 0, name: "Fallbacks" },
      { index: 2, name: "None of group 2" },
    ]);
  });
});
