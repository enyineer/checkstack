import { describe, expect, it } from "bun:test";
import { buildYourTeams, memberOnlyTeams, yourTeamRoleLabel } from "./your-teams.logic";

describe("buildYourTeams", () => {
  it("lists plain memberships as Member", () => {
    expect(
      buildYourTeams({
        teams: [{ id: "t1", name: "Payments" }],
        managedTeams: [],
      }),
    ).toEqual([{ id: "t1", name: "Payments", role: "member" }]);
  });

  it("a manager role wins over membership, and manager-only teams are included", () => {
    const result = buildYourTeams({
      teams: [
        { id: "t2", name: "Platform" },
        { id: "t1", name: "Payments" },
      ],
      managedTeams: [
        { id: "t1", name: "Payments" },
        { id: "t3", name: "Data" },
      ],
    });
    expect(result).toEqual([
      { id: "t3", name: "Data", role: "manager" },
      { id: "t1", name: "Payments", role: "manager" },
      { id: "t2", name: "Platform", role: "member" },
    ]);
  });

  it("is empty for someone in no team", () => {
    expect(buildYourTeams({ teams: [], managedTeams: [] })).toEqual([]);
  });

  it("labels roles for the person", () => {
    expect(yourTeamRoleLabel({ role: "manager" })).toBe("Manager");
    expect(yourTeamRoleLabel({ role: "member" })).toBe("Member");
  });
});

describe("memberOnlyTeams", () => {
  it("lists the teams the person belongs to but does not manage", () => {
    expect(
      memberOnlyTeams({
        teams: [
          { id: "a", name: "Alpha", role: "manager" },
          { id: "b", name: "Beta", role: "member" },
        ],
      }).map((team) => team.id),
    ).toEqual(["b"]);
  });
});
