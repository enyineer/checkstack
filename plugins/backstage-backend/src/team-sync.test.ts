import { describe, expect, it } from "bun:test";

import type { BackstageGroupEntity } from "@checkstack/backstage-common";

import { applyTeamSync, previewTeamSync, teamSyncAuditDetails, type TeamSyncAuthPort, type TeamSyncCatalogPort } from "./team-sync";
import type { BackstageTeamSyncStore, ManagedTeam } from "./team-sync-store";

function fakeStore(seed: { managed?: ManagedTeam[]; added?: Record<string, string[]> } = {}) {
  const managed = new Map((seed.managed ?? []).map((team) => [team.teamId, team]));
  const added = new Map<string, Set<string>>(
    Object.entries(seed.added ?? {}).map(([teamId, userIds]) => [teamId, new Set(userIds)]),
  );
  const store: BackstageTeamSyncStore = {
    async listManaged(providerId) {
      return [...managed.values()].filter((team) => team.providerId === providerId);
    },
    async listAddedMembers(teamIds) {
      const map = new Map<string, string[]>();
      for (const teamId of teamIds) map.set(teamId, [...(added.get(teamId) ?? [])]);
      return map;
    },
    async markManaged(team) {
      managed.set(team.teamId, team);
    },
    async recordAddedMember({ teamId, userId }) {
      const set = added.get(teamId) ?? new Set<string>();
      set.add(userId);
      added.set(teamId, set);
    },
    async removeAddedMember({ teamId, userId }) {
      added.get(teamId)?.delete(userId);
    },
    async unmarkManaged(teamId) {
      managed.delete(teamId);
    },
  };
  return { store, managed, added };
}

function fakeAuth(seed: Record<string, string[]> = {}) {
  const members = new Map<string, Set<string>>(
    Object.entries(seed).map(([teamId, userIds]) => [teamId, new Set(userIds)]),
  );
  let created = 0;
  const auth: TeamSyncAuthPort = {
    async listTeams() {
      return [...members.keys()].map((id) => ({ id, name: id }));
    },
    async getTeamMembers(teamId) {
      return [...(members.get(teamId) ?? [])];
    },
    async createTeam() {
      created += 1;
      const id = `new-${created}`;
      members.set(id, new Set());
      return id;
    },
    async addUserToTeam({ teamId, userId }) {
      const set = members.get(teamId) ?? new Set<string>();
      set.add(userId);
      members.set(teamId, set);
    },
    async removeUserFromTeam({ teamId, userId }) {
      members.get(teamId)?.delete(userId);
    },
  };
  return { auth, members };
}

function catalog(
  groups: BackstageGroupEntity[],
  resolved: Record<string, string>,
): TeamSyncCatalogPort {
  return {
    async listGroups() {
      return groups;
    },
    async resolveUserIds(refs) {
      const map = new Map<string, string>();
      for (const ref of refs) {
        const userId = resolved[ref];
        if (userId !== undefined) map.set(ref, userId);
      }
      return map;
    },
  };
}

const GROUP: BackstageGroupEntity = {
  kind: "Group",
  metadata: { name: "payments", namespace: "default", title: "Payments" },
  spec: { members: ["jane", "bob"] },
};

describe("team sync service", () => {
  it("previews a create for a group with no team yet", async () => {
    const { store } = fakeStore();
    const { auth } = fakeAuth();
    const plan = await previewTeamSync({
      store,
      auth,
      catalog: catalog([GROUP], { "user:default/jane": "u-jane", "user:default/bob": "u-bob" }),
      providerId: "p1",
      options: { createTeamPerGroup: true },
    });
    expect(plan.teams).toHaveLength(1);
    expect(plan.teams[0]).toMatchObject({ action: "create", teamName: "Payments" });
    expect(plan.teams[0]?.addMembers).toEqual(["u-bob", "u-jane"]);
  });

  it("adds the members a catalog derives from User.spec.memberOf (hasMember relations)", async () => {
    // A catalog whose users declare `memberOf` returns groups with no
    // `spec.members`; the membership is only in the computed relations.
    const memberOfGroup: BackstageGroupEntity = {
      kind: "Group",
      metadata: { name: "payments", namespace: "default", title: "Payments" },
      spec: {},
      relations: [
        { type: "hasMember", targetRef: "user:default/jane" },
        { type: "ownerOf", targetRef: "component:default/payments-api" },
      ],
    };
    const { store } = fakeStore();
    const { auth } = fakeAuth();
    const plan = await previewTeamSync({
      store,
      auth,
      catalog: catalog([memberOfGroup], { "user:default/jane": "u-jane" }),
      providerId: "p1",
      options: { createTeamPerGroup: true },
    });
    expect(plan.teams[0]?.addMembers).toEqual(["u-jane"]);
  });

  it("applies the plan: creates the team, adds members and records them", async () => {
    const { store, managed, added } = fakeStore();
    const { auth, members } = fakeAuth();
    const plan = await previewTeamSync({
      store,
      auth,
      catalog: catalog([GROUP], { "user:default/jane": "u-jane" }),
      providerId: "p1",
      options: { createTeamPerGroup: true },
    });
    const result = await applyTeamSync({ plan, store, auth, providerId: "p1" });
    expect(result.created).toBe(1);
    expect(result.added).toBe(1);
    expect([...managed.values()][0]).toMatchObject({ groupRef: "group:default/payments" });
    const teamId = [...managed.keys()][0] ?? "";
    expect([...(members.get(teamId) ?? [])]).toEqual(["u-jane"]);
    expect([...(added.get(teamId) ?? [])]).toEqual(["u-jane"]);
  });

  it("removes a member the import added but never a manually added one", async () => {
    const { store, added } = fakeStore({
      managed: [{ teamId: "t1", providerId: "p1", groupRef: "group:default/payments", teamName: "Payments" }],
      added: { t1: ["gone"] },
    });
    const { auth, members } = fakeAuth({ t1: ["manual-1", "gone"] });
    // The group now lists nobody: the import-added member goes, the manual one stays.
    const plan = await previewTeamSync({
      store,
      auth,
      catalog: catalog([{ ...GROUP, spec: { members: [] } }], {}),
      providerId: "p1",
      options: { createTeamPerGroup: true },
    });
    expect(plan.teams[0]?.removeMembers).toEqual(["gone"]);
    expect(plan.teams[0]?.removeMembers).not.toContain("manual-1");
    const result = await applyTeamSync({ plan, store, auth, providerId: "p1" });
    expect(result.removed).toBe(1);
    expect([...(members.get("t1") ?? [])]).toEqual(["manual-1"]);
    expect([...(added.get("t1") ?? [])]).toEqual([]);
  });

  it("reports a managed team no group maps to as an orphan", async () => {
    const { store } = fakeStore({
      managed: [{ teamId: "t1", providerId: "p1", groupRef: "group:default/legacy", teamName: "Legacy" }],
    });
    const { auth } = fakeAuth({ t1: [] });
    const plan = await previewTeamSync({
      store,
      auth,
      catalog: catalog([GROUP], {}),
      providerId: "p1",
      options: { createTeamPerGroup: true },
    });
    expect(plan.orphanTeamIds).toEqual(["t1"]);
  });
});

describe("teamSyncAuditDetails", () => {
  it("names the provider and every count, for the manual and automatic paths", () => {
    const details = teamSyncAuditDetails({
      providerId: "prov-1",
      result: {
        created: 1,
        updated: 2,
        added: 3,
        removed: 4,
        orphanTeamIds: ["t9"],
        unresolvedMembers: [{ teamName: "Payments", userRef: "user:default/jane" }],
      },
    });
    expect(details).toMatchObject({
      providerId: "prov-1",
      created: 1,
      updated: 2,
      added: 3,
      removed: 4,
      orphanTeamIds: ["t9"],
    });
    expect(String(details.detail)).toContain("prov-1");
  });
});
