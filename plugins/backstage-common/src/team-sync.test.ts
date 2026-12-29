import { describe, expect, it } from "bun:test";

import {
  backstageGroupEntitySchema,
  buildTeamGroups,
  groupMemberRefs,
  normalizeMemberRef,
  planTeamSync,
  type BackstageTeamGroup,
  type CheckstackTeam,
} from "./team-sync";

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

describe("refs in any case", () => {
  it("finds the account of a member the catalog spells with capitals", () => {
    const [group] = buildTeamGroups({
      entities: [
        backstageGroupEntitySchema.parse({
          kind: "Group",
          metadata: { name: "Payments" },
          spec: { members: ["JaneDoe"] },
          relations: [{ type: "hasMember", targetRef: "user:default/janedoe" }],
        }),
      ],
      resolveUserId: (ref) => (ref === "user:default/janedoe" ? "u1" : undefined),
    });
    expect(group).toMatchObject({
      groupRef: "group:default/payments",
      memberUserIds: ["u1"],
      unresolvedMembers: [],
    });
  });
});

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
    expect(plan.orphanTeams).toEqual([{ id: "t2", name: "Legacy" }]);
    expect(plan.summary).toEndWith(", 1 team no longer in Backstage");
  });

  it("keeps the people of every group that shares one team", () => {
    const plan = planTeamSync({
      groups: [
        group({ memberUserIds: ["u1", "u3"] }),
        group({ groupRef: "group:default/search", teamName: "Search", memberUserIds: ["u2", "u3"] }),
      ],
      teams: [
        team({
          id: "t9",
          name: "Everyone",
          members: [
            { userId: "u1", source: "backstage" },
            { userId: "u2", source: "backstage" },
            { userId: "gone", source: "backstage" },
          ],
        }),
      ],
      options: { createTeamPerGroup: false, fallbackTeamId: "t9" },
    });
    expect(plan.teams.map((entry) => entry.removeMembers)).toEqual([["gone"], []]);
    expect(plan.teams.map((entry) => entry.addMembers)).toEqual([["u3"], []]);
  });

  it("creates no team when teams per group are off and there is no fallback", () => {
    const plan = planTeamSync({
      groups: [group()],
      teams: [],
      options: { createTeamPerGroup: false },
    });
    expect(plan.teams).toEqual([]);
  });

  it("names the existing team id on an update entry", () => {
    const plan = planTeamSync({
      groups: [group()],
      teams: [team({ id: "t7" })],
      options: { createTeamPerGroup: true },
    });
    expect(plan.teams[0]?.action).toBe("update");
    expect(plan.teams[0]?.teamId).toBe("t7");
  });

  it("uses the admin group-to-team map first and reports the mapping source", () => {
    const plan = planTeamSync({
      groups: [group({ groupRef: "group:default/payments" })],
      teams: [team({ id: "t9", name: "Finance" })],
      options: {
        createTeamPerGroup: true,
        groupTeamMap: { "group:default/payments": "t9" },
      },
    });
    expect(plan.teams[0]?.teamId).toBe("t9");
    expect(plan.teams[0]?.teamName).toBe("Finance");
    expect(plan.teams[0]?.mappingSource).toBe("map");
    expect(plan.teams[0]?.mappedTeamId).toBe("t9");
  });

  it("reports the mapping source for name, fallback and new teams", () => {
    const byName = planTeamSync({
      groups: [group()],
      teams: [team({ id: "t7" })],
      options: { createTeamPerGroup: true },
    });
    expect(byName.teams[0]?.mappingSource).toBe("name");

    const byFallback = planTeamSync({
      groups: [group()],
      teams: [team({ id: "t9", name: "Other" })],
      options: { createTeamPerGroup: false, fallbackTeamId: "t9" },
    });
    expect(byFallback.teams[0]?.mappingSource).toBe("fallback");

    const byNew = planTeamSync({
      groups: [group()],
      teams: [],
      options: { createTeamPerGroup: true },
    });
    expect(byNew.teams[0]?.mappingSource).toBe("new");
  });

  it("summarizes the plan in one readable line", () => {
    const plan = planTeamSync({
      groups: [group()],
      teams: [],
      options: { createTeamPerGroup: true },
    });
    expect(plan.summary).toBe("1 team, 2 members to add, 0 to remove");
  });
});

describe("buildTeamGroups (catalog to groups)", () => {
  const resolve = (userRef: string) => ({ "user:default/jane": "u-jane", "user:default/bob": "u-bob" })[userRef];

  it("canonicalizes member refs and resolves them to user ids", () => {
    expect(normalizeMemberRef({ ref: "jane" })).toBe("user:default/jane");
    expect(normalizeMemberRef({ ref: "default/bob" })).toBe("user:default/bob");
    expect(normalizeMemberRef({ ref: "user:other/x" })).toBe("user:other/x");
  });

  it("builds groups with resolved and unresolved members, ignoring non-groups", () => {
    const groups = buildTeamGroups({
      resolveUserId: resolve,
      entities: [
        {
          kind: "Group",
          metadata: { name: "payments", namespace: "default", title: "Payments" },
          spec: { members: ["jane", "user:default/bob", "user:default/ghost"] },
        },
        { kind: "Component", metadata: { name: "payments-api", namespace: "default" } },
      ],
    });
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      groupRef: "group:default/payments",
      teamName: "Payments",
      memberUserIds: ["u-bob", "u-jane"],
      unresolvedMembers: ["user:default/ghost"],
    });
  });

  it("reads members a catalog derives from User.spec.memberOf (hasMember relations)", () => {
    const entity = {
      kind: "Group",
      metadata: { name: "payments", namespace: "default" },
      // A group whose users declare `memberOf` carries no `spec.members`.
      spec: {},
      relations: [
        { type: "hasMember", targetRef: "user:default/jane" },
        { type: "ownerOf", targetRef: "component:default/payments-api" },
        { type: "hasMember", targetRef: "user:default/bob" },
      ],
    };
    expect(groupMemberRefs({ entity })).toEqual(["user:default/jane", "user:default/bob"]);
    const groups = buildTeamGroups({ resolveUserId: resolve, entities: [entity] });
    expect(groups[0]).toMatchObject({ memberUserIds: ["u-bob", "u-jane"], unresolvedMembers: [] });
  });

  it("merges spec.members with hasMember relations without duplicates", () => {
    const entity = {
      kind: "Group",
      metadata: { name: "payments", namespace: "default" },
      spec: { members: ["jane"] },
      relations: [{ type: "hasMember", targetRef: "user:default/jane" }, { type: "hasMember", targetRef: "user:default/bob" }],
    };
    expect(groupMemberRefs({ entity })).toEqual(["jane", "user:default/jane", "user:default/bob"]);
    expect(buildTeamGroups({ resolveUserId: resolve, entities: [entity] })[0]?.memberUserIds).toEqual(["u-bob", "u-jane"]);
  });

  it("falls back to the group name when it has no title", () => {
    const groups = buildTeamGroups({
      resolveUserId: resolve,
      entities: [{ kind: "group", metadata: { name: "finance", namespace: "default" } }],
    });
    expect(groups[0]).toMatchObject({ teamName: "finance", memberUserIds: [], unresolvedMembers: [] });
  });
});
