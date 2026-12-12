import { describe, expect, it } from "bun:test";

import { planTeamSync, type BackstageTeamGroup, type CheckstackTeam } from "./team-sync";

function group(overrides: Partial<BackstageTeamGroup> = {}): BackstageTeamGroup {
  return {
    groupRef: "group:default/payments",
    teamName: "Payments",
    memberUserIds: ["u1", "u2"],
    unresolvedMembers: [],
    ...overrides,
  };
}

function team(overrides: Partial<CheckstackTeam> = {}): CheckstackTeam {
  return {
    id: "t1",
    name: "Payments",
    managedByBackstage: true,
    members: [
      { userId: "u1", source: "backstage" },
      { userId: "manual-1", source: "manual" },
      { userId: "gone", source: "backstage" },
    ],
    ...overrides,
  };
}

describe("planTeamSync (dry run)", () => {
  it("creates a team per group and adds its members", () => {
    const plan = planTeamSync({
      groups: [group()],
      teams: [],
      options: { createTeamPerGroup: true },
    });
    expect(plan.teams).toHaveLength(1);
    expect(plan.teams[0]?.action).toBe("create");
    expect(plan.teams[0]?.addMembers).toEqual(["u1", "u2"]);
    expect(plan.teams[0]?.removeMembers).toEqual([]);
  });

  it("never removes a manually added member, only ones the import added", () => {
    const plan = planTeamSync({
      groups: [group({ memberUserIds: ["u1"] })],
      teams: [team()],
      options: { createTeamPerGroup: true },
    });
    expect(plan.teams[0]?.removeMembers).toEqual(["gone"]);
    expect(plan.teams[0]?.removeMembers).not.toContain("manual-1");
    expect(plan.teams[0]?.addMembers).toEqual([]);
  });

  it("maps a group to an existing team and reports unresolved members", () => {
    const plan = planTeamSync({
      groups: [group({ unresolvedMembers: ["user:default/ghost"] })],
      teams: [team({ id: "t9", name: "Other" })],
      options: { createTeamPerGroup: false, fallbackTeamId: "t9" },
    });
    expect(plan.teams[0]?.teamName).toBe("Other");
    expect(plan.teams[0]?.unresolvedMembers).toEqual(["user:default/ghost"]);
  });

  it("reports a managed team no group maps to as an orphan", () => {
    const plan = planTeamSync({
      groups: [group()],
      teams: [team(), team({ id: "t2", name: "Legacy", managedByBackstage: true, members: [] })],
      options: { createTeamPerGroup: true },
    });
    expect(plan.orphanTeamIds).toEqual(["t2"]);
  });
});
