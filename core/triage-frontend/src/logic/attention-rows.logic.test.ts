import { describe, expect, it } from "bun:test";
import {
  FIXTURE_NOW,
  makeAcknowledgement,
  makeGroup,
  makeIssue,
  makeSpanning,
  minutesAgo,
} from "../testing/fixtures";
import {
  affectedText,
  buildAttentionRows,
  dedupePlatformProblems,
  primaryTarget,
  rowTarget,
  staleUpdateText,
} from "./attention-rows.logic";
import { ownerModel, ownerText, issueChips } from "./home-table.logic";

const ids = (rows: readonly { id: string }[]) => rows.map((row) => row.id);

describe("buildAttentionRows", () => {
  it("lists incidents and systems together, worst first, handled ones apart", () => {
    const rows = buildAttentionRows({
      data: {
        groups: [
          makeGroup({ systemId: "watch", status: null, worstSeverity: "info" }),
          makeGroup({ systemId: "slo", status: "degraded", worstSeverity: "warn" }),
          makeGroup({ systemId: "down", worstSeverity: "error" }),
          makeGroup({ systemId: "taken", acknowledgement: makeAcknowledgement() }),
        ],
        spanningIssues: [makeSpanning({ inScope: false })],
      },
    });
    expect(ids(rows.open)).toEqual(["issue:incident:inc-2", "down", "slo", "watch"]);
    expect(ids(rows.handled)).toEqual(["taken"]);
  });

  it("gives a system whose only problem is the incident no second row", () => {
    const covered = makeGroup({
      systemId: "covered",
      issues: [makeIssue({ kind: "incident", spanningId: "incident:inc-2" })],
    });
    const more = makeGroup({
      systemId: "more",
      issues: [
        makeIssue({ id: "1", kind: "incident", spanningId: "incident:inc-2" }),
        makeIssue({ id: "2" }),
      ],
    });
    const rows = buildAttentionRows({
      data: { groups: [covered, more], spanningIssues: [makeSpanning()] },
    });
    expect(ids(rows.open)).toEqual(["issue:incident:inc-2", "more"]);
    const [incident] = rows.open;
    expect(incident.kind === "issue" ? incident.systems : []).toEqual([covered]);
  });

  it("keeps a system whose incident is not listed (nothing gets lost)", () => {
    const group = makeGroup({
      issues: [makeIssue({ kind: "incident", spanningId: "incident:gone" })],
    });
    expect(ids(buildAttentionRows({ data: { groups: [group], spanningIssues: [] } }).open)).toEqual(["s1"]);
  });
});

describe("incident row texts", () => {
  it("names the affected systems and counts the rest", () => {
    expect(affectedText({ names: ["a"], total: 1 })).toBe("a");
    expect(affectedText({ names: ["a", "b"], total: 2 })).toBe("a and b");
    expect(affectedText({ names: ["a", "b", "c"], total: 3 })).toBe("a, b and c");
    expect(affectedText({ names: ["a", "b", "c"], total: 7 })).toBe("a, b, c and 4 more");
  });

  it("says when nobody wrote an update for a while", () => {
    expect(staleUpdateText({ updatedAt: minutesAgo(60), now: FIXTURE_NOW })).toBe("No update for 1 h");
    expect(staleUpdateText({ updatedAt: minutesAgo(5), now: FIXTURE_NOW })).toBeNull();
    expect(staleUpdateText({ updatedAt: null, now: FIXTURE_NOW })).toBeNull();
  });

  it("leads to the incident, unless the reader may not open it", () => {
    const row = {
      kind: "issue" as const,
      id: "issue:x",
      tone: "error" as const,
      issue: makeSpanning({ accessRule: "incident.incident.read" }),
      systems: [],
    };
    expect(rowTarget({ row, grantedRules: [] })).toBeNull();
    expect(rowTarget({ row, grantedRules: ["incident.incident.read"] })).toEqual({
      kind: "primary-action",
      label: "View incident",
      href: "/incident/inc-2",
    });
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
    ).toEqual({ kind: "problem", label: "View problem", href: "/problems/9" });
    expect(
      primaryTarget({ group: makeGroup({ issues: [incident] }), grantedRules: [] }),
    ).toEqual({ kind: "primary-action", label: "Open incident", href: "/incidents/1" });
    expect(
      primaryTarget({ group: makeGroup({ issues: [makeIssue()] }), grantedRules: [] }),
    ).toEqual({ kind: "system", label: "View system", href: "/systems/s1" });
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
    expect(ownerText({ model: ownerModel({ group: { ownerTeam: null, ownerSource: null } }) })).toBe("No owning team");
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
