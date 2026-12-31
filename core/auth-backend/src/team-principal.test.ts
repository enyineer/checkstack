import { describe, expect, test } from "bun:test";
import { decideTeamReadable, teamsVouchedByManagers } from "./team-principal";

describe("decideTeamReadable (team principal)", () => {
  const base = {
    objectIds: ["sys-a", "sys-b", "sys-c"],
    teamExists: true,
    teamReadableIds: new Set<string>(),
    publicReadable: false,
    privateIds: new Set<string>(),
  };

  test("a team grant (direct or inherited) makes the object readable", () => {
    expect(
      decideTeamReadable({ ...base, teamReadableIds: new Set(["sys-b"]) }),
    ).toEqual(["sys-b"]);
  });

  test("no grant and no public access: nothing is readable", () => {
    expect(decideTeamReadable(base)).toEqual([]);
  });

  test("a public object is readable when guests may read the type", () => {
    expect(
      decideTeamReadable({
        ...base,
        publicReadable: true,
        privateIds: new Set(["sys-c"]),
      }),
    ).toEqual(["sys-a", "sys-b"]);
  });

  test("a team-private object stays readable through a team grant", () => {
    expect(
      decideTeamReadable({
        ...base,
        publicReadable: true,
        privateIds: new Set(["sys-c"]),
        teamReadableIds: new Set(["sys-c"]),
      }),
    ).toEqual(["sys-a", "sys-b", "sys-c"]);
  });

  test("teams hold no global rules: a non-public type needs a grant", () => {
    expect(
      decideTeamReadable({ ...base, publicReadable: false, privateIds: new Set() }),
    ).toEqual([]);
  });

  test("an unknown (deleted) team reads nothing, even public objects", () => {
    expect(
      decideTeamReadable({
        ...base,
        teamExists: false,
        publicReadable: true,
        teamReadableIds: new Set(["sys-a"]),
      }),
    ).toEqual([]);
  });
});

describe("teamsVouchedByManagers (rule-gated kinds)", () => {
  test("a team with a manager holding the rule is vouched for", () => {
    expect(
      teamsVouchedByManagers({
        teamIds: ["t1", "t2"],
        managers: [
          { teamId: "t1", userId: "alice" },
          { teamId: "t2", userId: "bob" },
        ],
        ruleHolders: new Set(["alice"]),
      }),
    ).toEqual(["t1"]);
  });

  test("a team without managers is never vouched for", () => {
    expect(
      teamsVouchedByManagers({
        teamIds: ["t1"],
        managers: [],
        ruleHolders: new Set(["alice"]),
      }),
    ).toEqual([]);
  });

  test("a member holding the rule does not vouch (only managers do)", () => {
    expect(
      teamsVouchedByManagers({
        teamIds: ["t1"],
        managers: [{ teamId: "t1", userId: "bob" }],
        ruleHolders: new Set(["member-carol"]),
      }),
    ).toEqual([]);
  });
});
