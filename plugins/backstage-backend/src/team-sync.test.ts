import { describe, expect, it } from "bun:test";

import type { BackstageGroupEntity, TeamSyncOptions } from "@checkstack/backstage-common";

import {
  applyTeamSync,
  previewTeamSync,
  teamSyncAuditDetails,
  type TeamSyncAuthPort,
  type TeamSyncCatalogPort,
  type TeamSyncLockPort,
} from "./team-sync";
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

/** An in-process stand-in for the Postgres advisory lock: a FIFO mutex per key. */
function fakeLock(): TeamSyncLockPort {
  const tails = new Map<string, Promise<unknown>>();
  return {
    async withLock({ key, fn }) {
      const previous = tails.get(key) ?? Promise.resolve();
      const run = previous.then(fn, fn);
      tails.set(key, run.catch(() => {}));
      return run;
    },
  };
}

function fakeAuth(seed: Record<string, string[]> = {}, names: Record<string, string> = {}) {
  const members = new Map<string, Set<string>>(
    Object.entries(seed).map(([teamId, userIds]) => [teamId, new Set(userIds)]),
  );
  let created = 0;
  const auth: TeamSyncAuthPort = {
    async listTeams() {
      return [...members.keys()].map((id) => ({ id, name: names[id] ?? id }));
    },
    async getTeamMembers(teamId) {
      return [...(members.get(teamId) ?? [])];
    },
    async createTeam({ name }) {
      created += 1;
      const id = `new-${created}`;
      // A slow remote call: a concurrent unlocked apply would interleave here.
      await new Promise((resolve) => setTimeout(resolve, 5));
      names[id] = name;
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

/** Preview, then apply that very preview, as the settings page does. */
async function apply({
  store,
  auth,
  groups,
  resolved,
  lock = fakeLock(),
  options = { createTeamPerGroup: true },
  previewId,
}: {
  store: BackstageTeamSyncStore;
  auth: TeamSyncAuthPort;
  groups: BackstageGroupEntity[];
  resolved: Record<string, string>;
  lock?: TeamSyncLockPort;
  options?: TeamSyncOptions;
  previewId: string;
}) {
  return applyTeamSync({
    previewId,
    store,
    auth,
    catalog: catalog(groups, resolved),
    lock,
    providerId: "p1",
    loadOptions: async () => options,
  });
}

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
    const result = await apply({
      ...plan,
      store,
      auth,
      groups: [GROUP],
      resolved: { "user:default/jane": "u-jane" },
    });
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
    const result = await apply({
      ...plan,
      store,
      auth,
      groups: [{ ...GROUP, spec: { members: [] } }],
      resolved: {},
    });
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
    expect(plan.orphanTeams).toEqual([{ id: "t1", name: "t1" }]);
  });
});

describe("team sync idempotency", () => {
  const resolved = { "user:default/jane": "u-jane" };

  async function run({
    store,
    auth,
    lock,
  }: {
    store: BackstageTeamSyncStore;
    auth: TeamSyncAuthPort;
    lock: TeamSyncLockPort;
  }) {
    const plan = await previewTeamSync({
      store,
      auth,
      catalog: catalog([GROUP], resolved),
      providerId: "p1",
      options: { createTeamPerGroup: true },
    });
    return apply({ ...plan, store, auth, lock, groups: [GROUP], resolved });
  }

  it("a repeated apply updates the same team instead of creating another", async () => {
    const { store, managed } = fakeStore();
    const { auth, members } = fakeAuth();
    const lock = fakeLock();
    expect((await run({ store, auth, lock })).created).toBe(1);
    const second = await run({ store, auth, lock });
    expect(second.created).toBe(0);
    expect(second.updated).toBe(1);
    expect(members.size).toBe(1);
    expect(managed.size).toBe(1);
  });

  it("adopts an existing hand-made team of the same name instead of duplicating it", async () => {
    const { store } = fakeStore();
    const { auth, members } = fakeAuth({ "t-manual": ["u-keep"] }, { "t-manual": "payments" });
    const plan = await previewTeamSync({
      store,
      auth,
      catalog: catalog([GROUP], resolved),
      providerId: "p1",
      options: { createTeamPerGroup: true },
    });
    expect(plan.teams[0]).toMatchObject({ action: "update", teamId: "t-manual", mappingSource: "name" });
    const result = await apply({ ...plan, store, auth, groups: [GROUP], resolved });
    expect(result.created).toBe(0);
    expect(members.size).toBe(1);
    expect([...(members.get("t-manual") ?? [])].toSorted()).toEqual(["u-jane", "u-keep"]);
  });

  it("concurrent applies of one provider create the team once: the slower ones are refused", async () => {
    const { store, managed } = fakeStore();
    const { auth, members } = fakeAuth();
    const lock = fakeLock();
    // Both pods plan BEFORE either applies, so both plans say "create".
    const plans = await Promise.all(
      [1, 2, 3].map(() =>
        previewTeamSync({
          store,
          auth,
          catalog: catalog([GROUP], resolved),
          providerId: "p1",
          options: { createTeamPerGroup: true },
        }),
      ),
    );
    const results = await Promise.allSettled(
      plans.map((plan) => apply({ ...plan, store, auth, lock, groups: [GROUP], resolved })),
    );
    expect(results.map((result) => result.status)).toEqual(["fulfilled", "rejected", "rejected"]);
    expect(members.size).toBe(1);
    expect(managed.size).toBe(1);
  });
});

describe("applying needs the preview the person saw", () => {
  const resolved = { "user:default/jane": "u-jane" };
  const preview = (over: { providerId?: string; groups?: BackstageGroupEntity[] } = {}) => {
    const { store, managed } = fakeStore();
    const { auth, members } = fakeAuth();
    return {
      store,
      auth,
      managed,
      members,
      plan: previewTeamSync({
        store,
        auth,
        catalog: catalog(over.groups ?? [GROUP], resolved),
        providerId: over.providerId ?? "p1",
        options: { createTeamPerGroup: true },
      }),
    };
  };

  it("refuses the preview of another provider and changes nothing", async () => {
    // Both providers would do exactly the same, and it is still not the plan
    // the person confirmed.
    const { store, auth, members, managed, plan } = preview({ providerId: "p2" });
    const { previewId } = await plan;
    await expect(
      apply({ previewId, store, auth, groups: [GROUP], resolved }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(members.size).toBe(0);
    expect(managed.size).toBe(0);
  });

  it("refuses when Backstage changed since the preview", async () => {
    const { store, auth, members, plan } = preview();
    const { previewId } = await plan;
    await expect(
      apply({
        previewId,
        store,
        auth,
        groups: [GROUP],
        resolved: { ...resolved, "user:default/bob": "u-bob" },
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(members.size).toBe(0);
  });

  it("gives the same id for the same plan, so any server can check it", async () => {
    const [first, second, other] = await Promise.all([
      preview().plan,
      preview().plan,
      preview({ providerId: "p2" }).plan,
    ]);
    expect(first.previewId).toBe(second.previewId);
    expect(first.previewId).not.toBe(other.previewId);
  });
});

describe("the teams an admin picked", () => {
  it("finds a picked team whose name is not the group's", async () => {
    const { store } = fakeStore();
    const { auth } = fakeAuth({ t1: [], t2: [] }, { t1: "Money", t2: "Everyone else" });
    const search: BackstageGroupEntity = {
      kind: "Group",
      metadata: { name: "search", namespace: "default" },
    };
    const plan = await previewTeamSync({
      store,
      auth,
      catalog: catalog([GROUP, search], {}),
      providerId: "p1",
      options: {
        createTeamPerGroup: false,
        fallbackTeamId: "t2",
        groupTeamMap: { "group:default/payments": "t1" },
      },
    });
    expect(plan.teams.map((entry) => [entry.teamName, entry.action, entry.mappingSource])).toEqual([
      ["Money", "update", "map"],
      ["Everyone else", "update", "fallback"],
    ]);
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
        orphanTeams: [{ id: "t9", name: "Legacy" }],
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
