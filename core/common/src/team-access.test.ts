import { describe, expect, it } from "bun:test";
import {
  evaluateAccess,
  hasPrivateMarker,
  inheritedRoleSatisfies,
  isPrivateObject,
  isTeamRole,
  teamRoleSatisfies,
  teamRolesSatisfying,
  TEAM_ROLES,
  type InheritedAccess,
  type ObjectTuple,
} from "./team-access";

const team = (id: string, relation: string): ObjectTuple => ({
  relation,
  subjectType: "team",
  subjectId: id,
});
const PRIVATE: ObjectTuple = {
  relation: "private",
  subjectType: "public",
  subjectId: "*",
};
const parent = (...tuples: ObjectTuple[]) => ({ tuples });

describe("team roles", () => {
  it("orders viewer < responder < editor < owner", () => {
    expect([...TEAM_ROLES]).toEqual(["viewer", "responder", "editor", "owner"]);
  });

  it("maps each action to the roles that satisfy it", () => {
    expect(teamRolesSatisfying({ action: "read" })).toEqual([
      "viewer",
      "responder",
      "editor",
      "owner",
    ]);
    expect(teamRolesSatisfying({ action: "operate" })).toEqual([
      "responder",
      "editor",
      "owner",
    ]);
    expect(teamRolesSatisfying({ action: "manage" })).toEqual([
      "editor",
      "owner",
    ]);
    expect(teamRolesSatisfying({ action: "share" })).toEqual(["owner"]);
  });

  it("a responder operates but does not manage; only an owner shares", () => {
    expect(teamRoleSatisfies({ role: "responder", action: "operate" })).toBe(true);
    expect(teamRoleSatisfies({ role: "responder", action: "manage" })).toBe(false);
    expect(teamRoleSatisfies({ role: "editor", action: "share" })).toBe(false);
    expect(teamRoleSatisfies({ role: "owner", action: "share" })).toBe(true);
  });

  it("creator and private are not roles", () => {
    expect(isTeamRole("creator")).toBe(false);
    expect(isTeamRole("private")).toBe(false);
    expect(teamRoleSatisfies({ role: "creator", action: "read" })).toBe(false);
  });
});

describe("privacy", () => {
  it("detects the object's own marker", () => {
    expect(hasPrivateMarker({ tuples: [PRIVATE] })).toBe(true);
    expect(hasPrivateMarker({ tuples: [team("a", "viewer")] })).toBe(false);
  });

  it("a child is private when every linked system is private", () => {
    const inherited: InheritedAccess = {
      kind: "operational",
      parents: [parent(PRIVATE), parent(PRIVATE)],
    };
    expect(isPrivateObject({ tuples: [], inherited })).toBe(true);
  });

  it("a child touching one public system is not private", () => {
    const inherited: InheritedAccess = {
      kind: "operational",
      parents: [parent(PRIVATE), parent()],
    };
    expect(isPrivateObject({ tuples: [], inherited })).toBe(false);
  });

  it("a child with no link only has its own marker", () => {
    expect(isPrivateObject({ tuples: [], inherited: undefined })).toBe(false);
    expect(
      isPrivateObject({
        tuples: [],
        inherited: { kind: "operational", parents: [] },
      }),
    ).toBe(false);
  });
});

describe("inheritedRoleSatisfies: any vs all", () => {
  const teams = new Set(["t1"]);
  const s1 = parent(team("t1", "editor"));
  const s2 = parent(team("t1", "viewer"));
  const s3 = parent();

  it("read needs ANY linked system, whatever the kind", () => {
    for (const kind of ["operational", "configuration"] as const) {
      expect(
        inheritedRoleSatisfies({
          inherited: { kind, parents: [s2, s3] },
          teamIds: teams,
          action: "read",
        }),
      ).toBe(true);
    }
  });

  it("operational write needs ANY linked system", () => {
    const inherited: InheritedAccess = {
      kind: "operational",
      parents: [s1, s3],
    };
    expect(
      inheritedRoleSatisfies({ inherited, teamIds: teams, action: "manage" }),
    ).toBe(true);
    expect(
      inheritedRoleSatisfies({ inherited, teamIds: teams, action: "operate" }),
    ).toBe(true);
  });

  it("configuration write needs EVERY linked system", () => {
    const some: InheritedAccess = { kind: "configuration", parents: [s1, s3] };
    const all: InheritedAccess = {
      kind: "configuration",
      parents: [s1, parent(team("t1", "editor"))],
    };
    expect(
      inheritedRoleSatisfies({ inherited: some, teamIds: teams, action: "manage" }),
    ).toBe(false);
    expect(
      inheritedRoleSatisfies({ inherited: all, teamIds: teams, action: "manage" }),
    ).toBe(true);
  });

  it("a viewer role on a system does not operate or manage its children", () => {
    const inherited: InheritedAccess = { kind: "operational", parents: [s2] };
    expect(
      inheritedRoleSatisfies({ inherited, teamIds: teams, action: "operate" }),
    ).toBe(false);
  });

  it("a child with no linked system inherits nothing", () => {
    expect(
      inheritedRoleSatisfies({
        inherited: { kind: "operational", parents: [] },
        teamIds: teams,
        action: "read",
      }),
    ).toBe(false);
    expect(
      inheritedRoleSatisfies({ inherited: undefined, teamIds: teams, action: "read" }),
    ).toBe(false);
  });
});

describe("evaluateAccess", () => {
  const operational = (...parents: ReturnType<typeof parent>[]): InheritedAccess => ({
    kind: "operational",
    parents,
  });

  it("a global holder reads and writes a public object", () => {
    expect(
      evaluateAccess({ tuples: [], userTeamIds: [], action: "manage", hasGlobalAccess: true }),
    ).toBe(true);
  });

  it("a global holder is shut out of a private object with no role", () => {
    expect(
      evaluateAccess({ tuples: [PRIVATE], userTeamIds: [], action: "read", hasGlobalAccess: true }),
    ).toBe(false);
  });

  it("a global holder is shut out of a child whose every system is private", () => {
    expect(
      evaluateAccess({
        tuples: [],
        userTeamIds: ["t1"],
        action: "read",
        hasGlobalAccess: true,
        inherited: operational(parent(PRIVATE)),
      }),
    ).toBe(false);
  });

  it("a team role on the private system lets the team into the child", () => {
    expect(
      evaluateAccess({
        tuples: [],
        userTeamIds: ["t1"],
        action: "read",
        hasGlobalAccess: false,
        inherited: operational(parent(PRIVATE, team("t1", "viewer"))),
      }),
    ).toBe(true);
  });

  it("a Responder on the system operates but does not manage its child", () => {
    const inherited = operational(parent(team("t1", "responder")));
    const common = { tuples: [], userTeamIds: ["t1"], hasGlobalAccess: false, inherited };
    expect(evaluateAccess({ ...common, action: "operate" })).toBe(true);
    expect(evaluateAccess({ ...common, action: "manage" })).toBe(false);
  });

  it("a direct grant on the child works with no link at all", () => {
    expect(
      evaluateAccess({
        tuples: [team("t1", "editor")],
        userTeamIds: ["t1"],
        action: "manage",
        hasGlobalAccess: false,
      }),
    ).toBe(true);
  });

  it("an unlinked child gets direct grants only", () => {
    expect(
      evaluateAccess({
        tuples: [],
        userTeamIds: ["t1"],
        action: "read",
        hasGlobalAccess: false,
        inherited: operational(),
      }),
    ).toBe(false);
  });

  it("a team grant never restricts a global holder on a public object", () => {
    expect(
      evaluateAccess({
        tuples: [team("t2", "viewer")],
        userTeamIds: [],
        action: "manage",
        hasGlobalAccess: true,
      }),
    ).toBe(true);
  });

  it("only an owner shares", () => {
    const tuples = [team("t1", "editor"), team("t2", "owner")];
    expect(
      evaluateAccess({ tuples, userTeamIds: ["t1"], action: "share", hasGlobalAccess: false }),
    ).toBe(false);
    expect(
      evaluateAccess({ tuples, userTeamIds: ["t2"], action: "share", hasGlobalAccess: false }),
    ).toBe(true);
  });
});
