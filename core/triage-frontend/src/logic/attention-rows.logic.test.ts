import { describe, expect, it } from "bun:test";
import { makeGroup, makeIssue } from "../testing/fixtures";
import {
  dedupePlatformProblems,
  orderRows,
  primaryTarget,
} from "./attention-rows.logic";
import { ownerModel, ownerText, issueChips } from "./home-table.logic";

const acked = {
  byUserId: "u",
  byName: "Nico",
  at: "2026-12-08T11:00:00Z",
  note: null,
};

describe("orderRows", () => {
  it("puts acknowledged rows below the rest, keeping each part's order", () => {
    const rows = orderRows({
      groups: [
        makeGroup({ systemId: "a", acknowledgement: acked }),
        makeGroup({ systemId: "b" }),
        makeGroup({ systemId: "c", acknowledgement: acked }),
        makeGroup({ systemId: "d" }),
      ],
    });
    expect(rows.map((row) => row.systemId)).toEqual(["b", "d", "a", "c"]);
  });
});

describe("primaryTarget", () => {
  const incident = makeIssue({
    id: "i",
    href: "/incidents/1",
    primaryActionLabel: "Open incident",
  });
  const withProblem = makeIssue({ id: "p", problemHref: "/problems/9" });

  it("prefers the open problem over the incident over the system", () => {
    expect(
      primaryTarget({
        group: makeGroup({ issues: [incident, withProblem] }),
        grantedRules: [],
      }),
    ).toEqual({ kind: "problem", label: "Open problem", href: "/problems/9" });
    expect(
      primaryTarget({ group: makeGroup({ issues: [incident] }), grantedRules: [] }),
    ).toEqual({ kind: "primary-action", label: "Open incident", href: "/incidents/1" });
    expect(
      primaryTarget({ group: makeGroup({ issues: [makeIssue()] }), grantedRules: [] }),
    ).toEqual({ kind: "system", label: "Open system", href: "/systems/s1" });
  });

  it("skips a link the caller may not open", () => {
    const gated = makeIssue({ problemHref: "/problems/9", accessRule: "problems.read" });
    expect(
      primaryTarget({ group: makeGroup({ issues: [gated] }), grantedRules: [] })?.kind,
    ).toBe("system");
    expect(
      primaryTarget({
        group: makeGroup({ issues: [gated] }),
        grantedRules: ["problems.read"],
      })?.kind,
    ).toBe("problem");
  });

  it("is null when the row leads nowhere", () => {
    expect(
      primaryTarget({
        group: makeGroup({ systemHref: null, issues: [makeIssue()] }),
        grantedRules: [],
      }),
    ).toBeNull();
  });
});

describe("ownerModel", () => {
  it("reads owner, editor and none", () => {
    const team = { id: "t", name: "Payments" };
    expect(ownerText({ model: ownerModel({ group: { ownerTeam: team, ownerSource: "owner" } }) })).toBe("Payments");
    expect(ownerText({ model: ownerModel({ group: { ownerTeam: team, ownerSource: "editor" } }) })).toBe("Payments (editor)");
    expect(ownerText({ model: ownerModel({ group: { ownerTeam: null, ownerSource: null } }) })).toBe("No owner");
  });

  it("reads a team without a source as the owner", () => {
    expect(
      ownerModel({ group: { ownerTeam: { id: "t", name: "Payments" }, ownerSource: null } }),
    ).toEqual({ kind: "owner", team: "Payments" });
  });
});

describe("issueChips with environments", () => {
  it("adds the environment name to the issue's chip", () => {
    const group = makeGroup({
      issues: [
        makeIssue({ id: "1", title: "Latency above normal", environmentId: "e1" }),
        makeIssue({ id: "2", title: "Error rate", environmentId: null }),
        makeIssue({ id: "3", title: "Disk", environmentId: "unknown" }),
      ],
    });
    expect(
      issueChips({ group, environmentNames: new Map([["e1", "prod"]]) }).chips.map(
        (chip) => chip.label,
      ),
    ).toEqual(["Latency above normal (prod)", "Error rate", "Disk"]);
  });
});

describe("dedupePlatformProblems", () => {
  it("drops problems of systems already in the table and caps the list", () => {
    const problems = [
      { id: "1", systemId: null },
      { id: "2", systemId: "s1" },
      { id: "3", systemId: "s9" },
      { id: "4", systemId: null },
    ];
    expect(
      dedupePlatformProblems({
        problems,
        tableSystemIds: new Set(["s1"]),
        limit: 2,
      }).map((problem) => problem.id),
    ).toEqual(["1", "3"]);
  });
});
