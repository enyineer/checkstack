import { describe, expect, test } from "bun:test";
import {
  isSystemInScope,
  setScopeLabel,
  toggleScopeGroup,
  toggleScopeSystem,
  type ScopeValue,
} from "./event-feed-scope.logic";

const empty: ScopeValue = {
  systemIds: [],
  groupIds: [],
  excludedSystemIds: [],
  systemLabels: {},
};
const groups = [{ id: "g1", systemIds: ["a", "b"] }];

describe("event-feed scope edits", () => {
  test("a group includes its members, and turning it on clears exclusions", () => {
    const on = toggleScopeGroup({
      value: { ...empty, excludedSystemIds: ["a", "z"] },
      group: groups[0]!,
      on: true,
    });
    expect(on.groupIds).toEqual(["g1"]);
    expect(on.excludedSystemIds).toEqual(["z"]);
    expect(isSystemInScope({ value: on, groups, systemId: "b" })).toBe(true);
    const off = toggleScopeGroup({ value: on, group: groups[0]!, on: false });
    expect(off.groupIds).toEqual([]);
    expect(isSystemInScope({ value: off, groups, systemId: "b" })).toBe(false);
  });

  test("unticking a group member excludes it; ticking it again re-includes", () => {
    const withGroup = { ...empty, groupIds: ["g1"] };
    const excluded = toggleScopeSystem({ value: withGroup, groups, systemId: "a", on: false });
    expect(excluded.excludedSystemIds).toEqual(["a"]);
    expect(excluded.systemIds).toEqual([]);
    expect(isSystemInScope({ value: excluded, groups, systemId: "a" })).toBe(false);
    const back = toggleScopeSystem({ value: excluded, groups, systemId: "a", on: true });
    expect(back.excludedSystemIds).toEqual([]);
    // Covered by the group, so no explicit pick is added.
    expect(back.systemIds).toEqual([]);
  });

  test("a standalone system is an explicit pick", () => {
    const on = toggleScopeSystem({ value: empty, groups, systemId: "z", on: true });
    expect(on.systemIds).toEqual(["z"]);
    const off = toggleScopeSystem({ value: on, groups, systemId: "z", on: false });
    expect(off.systemIds).toEqual([]);
    expect(off.excludedSystemIds).toEqual([]);
  });

  test("a blank public label is removed", () => {
    const set = setScopeLabel({ value: empty, systemId: "a", label: "Payments" });
    expect(set.systemLabels).toEqual({ a: "Payments" });
    expect(setScopeLabel({ value: set, systemId: "a", label: "  " }).systemLabels).toEqual({});
  });
});
