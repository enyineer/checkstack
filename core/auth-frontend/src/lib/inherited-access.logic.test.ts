import { describe, expect, it } from "bun:test";
import {
  HIDDEN_PARENT_NAME,
  attachedThingsRuleText,
  buildInheritedLines,
  inheritanceRuleText,
  inheritedLineText,
  isPrivateThroughParents,
  linesAllow,
  toParentRefs,
} from "./inherited-access.logic";

const parents = [
  { id: "s2", name: "Search" },
  { id: "s1", name: "Checkout" },
];
const relations = [
  {
    objectId: "s1",
    isPublic: true,
    teams: [
      { teamId: "t-pay", teamName: "Payments", relation: "responder" },
      { teamId: "t-sre", teamName: "SRE", relation: "owner" },
    ],
  },
  {
    objectId: "s2",
    isPublic: true,
    teams: [{ teamId: "t-pay", teamName: "Payments", relation: "viewer" }],
  },
];

describe("inherited access lines", () => {
  it("formats the badge text as: via System X (Team Y, Role)", () => {
    expect(
      inheritedLineText({
        parentLabel: "System",
        parentName: "Checkout",
        teamName: "Payments",
        role: "responder",
      }),
    ).toBe("via System Checkout (Payments, Responder)");
  });

  it("lists one line per parent and team, sorted by parent then highest role", () => {
    const lines = buildInheritedLines({ parents, parentRelations: relations });
    expect(lines.map((l) => l.text)).toEqual([
      "via System Checkout (SRE, Owner)",
      "via System Checkout (Payments, Responder)",
      "via System Search (Payments, Viewer)",
    ]);
  });

  it("leaves out a team that also holds a direct grant on the child", () => {
    const lines = buildInheritedLines({
      parents,
      parentRelations: relations,
      directTeamIds: ["t-pay"],
    });
    expect(lines.map((l) => l.text)).toEqual(["via System Checkout (SRE, Owner)"]);
  });

  it("returns nothing when the parents' grants were not visible", () => {
    expect(buildInheritedLines({ parents, parentRelations: [] })).toEqual([]);
  });

  it("answers whether the lines allow an action", () => {
    const lines = buildInheritedLines({ parents, parentRelations: relations });
    expect(linesAllow({ lines, action: "share" })).toBe(true);
    expect(
      linesAllow({
        lines: lines.filter((l) => l.role !== "owner"),
        action: "manage",
      }),
    ).toBe(false);
  });
});

describe("private through parents", () => {
  it("is private only when every parent is private", () => {
    const priv = (id: string) => ({ objectId: id, isPublic: false, teams: [] });
    expect(
      isPrivateThroughParents({
        parents,
        parentRelations: [priv("s1"), priv("s2")],
      }),
    ).toBe(true);
    expect(
      isPrivateThroughParents({
        parents,
        parentRelations: [priv("s1"), relations[1]!],
      }),
    ).toBe(false);
    expect(isPrivateThroughParents({ parents: [], parentRelations: [] })).toBe(
      false,
    );
  });
});

describe("rule text", () => {
  it("explains a single parent simply", () => {
    expect(inheritanceRuleText({ kind: "operational", parentCount: 1 })).toContain(
      "same role",
    );
  });

  it("explains any for operational records and all for configuration", () => {
    expect(inheritanceRuleText({ kind: "operational", parentCount: 3 })).toContain(
      "any one of them is enough",
    );
    const config = inheritanceRuleText({ kind: "configuration", parentCount: 2 });
    expect(config).toContain("every one");
    expect(config).toContain("read it");
  });

  it("states the system-level rule without em dashes", () => {
    const text = attachedThingsRuleText();
    expect(text).toContain("follows the teams listed here");
    expect(text).toContain("every one");
    expect(text).not.toContain("—");
  });
});

describe("toParentRefs", () => {
  it("names parents and labels unreadable ones neutrally", () => {
    expect(
      toParentRefs({ parentIds: ["a", "b", "a"], names: { a: "Checkout" } }),
    ).toEqual([
      { id: "a", name: "Checkout" },
      { id: "b", name: HIDDEN_PARENT_NAME },
    ]);
  });
});
