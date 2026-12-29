import { describe, expect, it } from "bun:test";

import { AuthApi } from "@checkstack/auth-common";
import { CatalogApi } from "@checkstack/catalog-common";
import { NotificationApi } from "@checkstack/notification-common";
import type { RpcClient } from "@checkstack/backend-api";

import { createBackstageEntityLinkProvider } from "./entity-link-provider";
import type { BackstageLinkStore } from "./store";

const boundIds = (r: { subjects: Array<{ id: string; bound: boolean }> }) =>
  r.subjects.filter((s) => s.bound).map((s) => s.id);
const readableIds = (r: { subjects: Array<{ id: string; readable: boolean }> }) =>
  r.subjects.filter((s) => s.readable).map((s) => s.id);
const namesOf = (r: { subjects: Array<{ id: string; name?: string }> }) =>
  Object.fromEntries(
    r.subjects.flatMap((s) => (s.name === undefined ? [] : [[s.id, s.name]])),
  );


/**
 * The Backstage entity-link provider. For a `home` surface it resolves "my
 * systems" from the viewer's Checkstack identity (teams/ownership/follows),
 * not from component links. Regression: before the fix the provider resolved
 * the viewer's user ref through the component-link store, which has no rows, so
 * every home widget was denied.
 */

const SYSTEMS = [
  { id: "sys-owned", name: "Owned" },
  { id: "sys-followed", name: "Followed" },
  { id: "sys-group", name: "Group" },
  { id: "sys-other", name: "Other" },
];

function fakeUserClient({
  follows = [],
  groups = [],
  manageable = [],
  systems = SYSTEMS,
  environments = [],
}: {
  follows?: Array<{ targetTypeId: string; resourceKey: string }>;
  groups?: Array<{ id: string; systemIds: string[] }>;
  manageable?: string[];
  systems?: Array<{ id: string; name: string }>;
  environments?: Array<{ id: string; name: string; systemIds: string[] }>;
}): RpcClient {
  return {
    forPlugin(def: unknown) {
      if (def === CatalogApi) {
        return {
          listSystems: async () => ({ systems }),
          listEnvironments: async () => environments,
          listGroups: async () =>
            groups.map((group) => ({
              id: group.id,
              name: group.id,
              systemIds: group.systemIds,
              sortOrder: 0,
              metadata: null,
              createdAt: new Date(),
              updatedAt: new Date(),
            })),
        };
      }
      if (def === NotificationApi) {
        return { listMyFollows: async () => follows };
      }
      if (def === AuthApi) {
        return { listMyAccessibleResources: async () => ({ accessibleIds: manageable }) };
      }
      throw new Error("unexpected plugin");
    },
  } as unknown as RpcClient;
}

function fakeStore(): BackstageLinkStore {
  return {
    async upsert() {},
    async removeUndeclared() {
      return 0;
    },
    async listAssignedSystems() {
      return [];
    },
    async recordAssignedSystem() {},
    async upsertImported() {},
    async listForEntities() {
      return [];
    },
    async listAll() {
      return [];
    },
    async get() {
      return undefined;
    },
    async setIgnored() {},
    async clearIgnored() {},
    async removeForSystem() {
      return 0;
    },
  };
}

describe("createBackstageEntityLinkProvider home surface", () => {
  it("resolves my systems from ownership and direct follows", async () => {
    const provider = createBackstageEntityLinkProvider({ store: fakeStore() });
    const resolution = await provider.resolve({
      entityRefs: ["user:development/guest"],
      surface: "home",
      environment: "production",
      userClient: fakeUserClient({
        manageable: ["sys-owned"],
        follows: [{ targetTypeId: "catalog.system", resourceKey: "sys-followed" }],
      }),
      rpcClient: fakeUserClient({}),
    });
    expect(boundIds(resolution)).toEqual(["sys-owned", "sys-followed"]);
    expect(readableIds(resolution)).toEqual(["sys-owned", "sys-followed"]);
    expect(resolution.links).toEqual([]);
  });

  it("includes the systems of a followed group", async () => {
    const provider = createBackstageEntityLinkProvider({ store: fakeStore() });
    const resolution = await provider.resolve({
      entityRefs: ["user:development/guest"],
      surface: "home",
      environment: "production",
      userClient: fakeUserClient({
        follows: [{ targetTypeId: "catalog.group", resourceKey: "grp-1" }],
        groups: [{ id: "grp-1", systemIds: ["sys-group"] }],
      }),
      rpcClient: fakeUserClient({}),
    });
    expect(boundIds(resolution)).toEqual(["sys-group"]);
  });

  it("never returns a system the viewer cannot read", async () => {
    const provider = createBackstageEntityLinkProvider({ store: fakeStore() });
    const resolution = await provider.resolve({
      entityRefs: ["user:development/guest"],
      surface: "home",
      environment: "production",
      // The viewer follows a system that is not in their readable list.
      userClient: fakeUserClient({
        systems: SYSTEMS.filter((system) => system.id !== "sys-followed"),
        follows: [{ targetTypeId: "catalog.system", resourceKey: "sys-followed" }],
      }),
      rpcClient: fakeUserClient({}),
    });
    expect(boundIds(resolution)).toEqual([]);
  });
});

describe("createBackstageEntityLinkProvider instance scope", () => {
  const resolve = (args: {
    userClient: RpcClient;
    rpcClient?: RpcClient;
    environment?: string;
    filter?: { groupId?: string; mineOnly?: boolean };
  }) =>
    createBackstageEntityLinkProvider({ store: fakeStore() }).resolve({
      entityRefs: ["user:development/guest"],
      surface: "home",
      scope: "instance",
      environment: "production",
      rpcClient: fakeUserClient({}),
      ...args,
    });

  it("global-rule holder: every system the catalog returns is readable and bound", async () => {
    const resolution = await resolve({ userClient: fakeUserClient({}) });
    expect(readableIds(resolution)).toEqual(SYSTEMS.map((system) => system.id));
    expect(boundIds(resolution)).toEqual(readableIds(resolution));
  });

  it("team-grant holder: only the systems the catalog lets them read", async () => {
    const resolution = await resolve({
      userClient: fakeUserClient({ systems: [SYSTEMS[0]!] }),
    });
    expect(readableIds(resolution)).toEqual(["sys-owned"]);
    expect(boundIds(resolution)).toEqual(["sys-owned"]);
  });

  it("neither: nothing is readable", async () => {
    const resolution = await resolve({ userClient: fakeUserClient({ systems: [] }) });
    expect(readableIds(resolution)).toEqual([]);
    expect(boundIds(resolution)).toEqual([]);
  });

  it("a group filter narrows to the group's readable members only", async () => {
    const resolution = await resolve({
      userClient: fakeUserClient({
        systems: SYSTEMS.filter((system) => system.id !== "sys-other"),
        groups: [{ id: "grp-1", systemIds: ["sys-group", "sys-other"] }],
      }),
      filter: { groupId: "grp-1" },
    });
    expect(boundIds(resolution)).toEqual(["sys-group"]);
    expect(readableIds(resolution)).not.toContain("sys-other");
  });

  it("a group the viewer cannot see matches nothing", async () => {
    const resolution = await resolve({
      userClient: fakeUserClient({}),
      filter: { groupId: "missing" },
    });
    expect(boundIds(resolution)).toEqual([]);
    expect(readableIds(resolution).length).toBe(SYSTEMS.length);
  });

  it("mineOnly narrows to the viewer's own systems", async () => {
    const resolution = await resolve({
      userClient: fakeUserClient({
        manageable: ["sys-owned"],
        follows: [{ targetTypeId: "catalog.system", resourceKey: "sys-followed" }],
      }),
      filter: { mineOnly: true },
    });
    expect(boundIds(resolution)).toEqual(["sys-owned", "sys-followed"]);
  });

  it("names the readable systems, and only those", async () => {
    const resolution = await resolve({
      userClient: fakeUserClient({ systems: [SYSTEMS[0]!] }),
    });
    expect(namesOf(resolution)).toEqual({ "sys-owned": "Owned" });
  });

  describe("environment", () => {
    const environments = [
      { id: "env-prod", name: "Production", systemIds: ["sys-owned", "sys-other", "sys-hidden"] },
      { id: "env-stage", name: "staging", systemIds: ["sys-group"] },
    ];

    it("narrows to the systems attached to the named environment (case-insensitive) and reports its id", async () => {
      const resolution = await resolve({
        userClient: fakeUserClient({}),
        rpcClient: fakeUserClient({ environments }),
      });
      expect(resolution.environmentId).toBe("env-prod");
      expect(boundIds(resolution)).toEqual(["sys-owned", "sys-other"]);
      // The readable set is untouched: it is the access decision.
      expect(readableIds(resolution)).toEqual(SYSTEMS.map((system) => system.id));
    });

    it("never widens: a member system the viewer cannot read stays out", async () => {
      const resolution = await resolve({
        userClient: fakeUserClient({ systems: [SYSTEMS[0]!] }),
        rpcClient: fakeUserClient({ environments }),
      });
      expect(boundIds(resolution)).toEqual(["sys-owned"]);
      expect(boundIds(resolution)).not.toContain("sys-hidden");
    });

    it("is not narrowed when the instance has no environment of that name", async () => {
      const resolution = await resolve({
        userClient: fakeUserClient({}),
        rpcClient: fakeUserClient({ environments }),
        environment: "canary",
      });
      expect(resolution.environmentId).toBeUndefined();
      expect(boundIds(resolution)).toEqual(SYSTEMS.map((system) => system.id));
    });

    it("combines with a group filter (the intersection)", async () => {
      const resolution = await resolve({
        userClient: fakeUserClient({ groups: [{ id: "grp-1", systemIds: ["sys-other", "sys-group"] }] }),
        rpcClient: fakeUserClient({ environments }),
        filter: { groupId: "grp-1" },
      });
      expect(boundIds(resolution)).toEqual(["sys-other"]);
    });

    it("reads the membership with the service client, not the viewer's (a team member may hold no environment rule)", async () => {
      const resolution = await resolve({
        userClient: fakeUserClient({ environments: [] }),
        rpcClient: fakeUserClient({ environments }),
      });
      expect(resolution.environmentId).toBe("env-prod");
    });
  });
});
