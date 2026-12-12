import { describe, expect, it } from "bun:test";

import { AuthApi } from "@checkstack/auth-common";
import { CatalogApi } from "@checkstack/catalog-common";
import { NotificationApi } from "@checkstack/notification-common";
import type { RpcClient } from "@checkstack/backend-api";

import { createBackstageEntityLinkProvider } from "./entity-link-provider";
import type { BackstageLinkStore } from "./store";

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
}: {
  follows?: Array<{ targetTypeId: string; resourceKey: string }>;
  groups?: Array<{ id: string; systemIds: string[] }>;
  manageable?: string[];
  systems?: Array<{ id: string; name: string }>;
}): RpcClient {
  return {
    forPlugin(def: unknown) {
      if (def === CatalogApi) {
        return {
          listSystems: async () => ({ systems }),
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
    expect(resolution.boundSystemIds).toEqual(["sys-owned", "sys-followed"]);
    expect(resolution.readableSystemIds).toEqual(["sys-owned", "sys-followed"]);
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
    expect(resolution.boundSystemIds).toEqual(["sys-group"]);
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
    expect(resolution.boundSystemIds).toEqual([]);
  });
});
