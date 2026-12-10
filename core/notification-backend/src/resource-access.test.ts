import { describe, expect, it, mock } from "bun:test";
import {
  createNotificationResourceAccessRegistry,
  filterRecipientsByReadAccess,
  filterVisibleGroupIds,
  readPrincipalOf,
  resourcesOfGroup,
  type GroupResourceIndex,
  type NotificationResourceAccessResolver,
} from "./resource-access";

const index: GroupResourceIndex = {
  specs: [
    { ownerPlugin: "incident", localId: "updates", targetTypeId: "catalog.system" },
    { ownerPlugin: "incident", localId: "group-updates", targetTypeId: "catalog.group" },
    { ownerPlugin: "satellite", localId: "connection", targetTypeId: "satellite.satellite" },
  ],
  targets: [
    { targetTypeId: "catalog.system", legacyGroupIdTemplate: "catalog.system.{resourceKey}" },
    { targetTypeId: "catalog.group", legacyGroupIdTemplate: "catalog.group.{resourceKey}" },
    { targetTypeId: "satellite.satellite", legacyGroupIdTemplate: null },
  ],
};

/** Resolver: global holders read all; others read only `teamReadable`. */
function catalogLikeResolver(teamReadable: string[]): NotificationResourceAccessResolver {
  return {
    targetTypeIds: ["catalog.system", "catalog.group"],
    filterReadable: mock(async ({
      principals,
      resourceKeys,
    }: Parameters<NotificationResourceAccessResolver["filterReadable"]>[0]) => {
      const out = new Map<string, Set<string>>();
      for (const p of principals) {
        const global = p.accessRules?.includes("catalog.system.read") ?? false;
        out.set(
          p.userId,
          new Set(resourceKeys.filter((k) => global || teamReadable.includes(k))),
        );
      }
      return out;
    }),
  };
}

describe("resourcesOfGroup", () => {
  it("maps a spec group to its target + resource key", () => {
    expect(resourcesOfGroup({ groupId: "incident.updates.sys-1", index })).toEqual([
      { targetTypeId: "catalog.system", resourceKey: "sys-1" },
    ]);
  });

  it("maps a legacy group via the target template", () => {
    expect(resourcesOfGroup({ groupId: "catalog.group.g-1", index })).toEqual([
      { targetTypeId: "catalog.group", resourceKey: "g-1" },
    ]);
  });

  it("returns nothing for a free-form plugin group", () => {
    expect(resourcesOfGroup({ groupId: "my-plugin.announcements", index })).toEqual([]);
  });
});

describe("filterVisibleGroupIds", () => {
  const groups = [
    "incident.updates.public-sys",
    "incident.updates.private-sys",
    "satellite.connection.sat-1",
    "my-plugin.announcements",
  ];
  const getResolverFor = (resolver: NotificationResourceAccessResolver) => (t: string) =>
    resolver.targetTypeIds.includes(t) ? resolver : undefined;

  it("hides groups of resources the user cannot read; keeps ungoverned + free-form groups", async () => {
    const resolver = catalogLikeResolver(["public-sys"]);
    const visible = await filterVisibleGroupIds({
      principal: { userId: "u1", userType: "user", accessRules: [] },
      groupIds: groups,
      index,
      getResolver: getResolverFor(resolver),
    });
    expect([...visible].sort()).toEqual([
      "incident.updates.public-sys",
      "my-plugin.announcements",
      "satellite.connection.sat-1",
    ]);
  });

  it("a user with read access keeps seeing everything (no action needed)", async () => {
    const resolver = catalogLikeResolver([]);
    const visible = await filterVisibleGroupIds({
      principal: { userId: "u1", userType: "user", accessRules: ["catalog.system.read"] },
      groupIds: groups,
      index,
      getResolver: getResolverFor(resolver),
    });
    expect(visible.size).toBe(groups.length);
  });

  it("fails closed on a resolver error (governed groups hidden)", async () => {
    const resolver: NotificationResourceAccessResolver = {
      targetTypeIds: ["catalog.system"],
      filterReadable: async () => {
        throw new Error("auth down");
      },
    };
    const onError = mock(() => {});
    const visible = await filterVisibleGroupIds({
      principal: { userId: "u1", userType: "user", accessRules: [] },
      groupIds: groups,
      index,
      getResolver: getResolverFor(resolver),
      onError,
    });
    expect(visible.has("incident.updates.public-sys")).toBe(false);
    expect(visible.has("my-plugin.announcements")).toBe(true);
    expect(onError).toHaveBeenCalled();
  });
});

describe("filterRecipientsByReadAccess", () => {
  it("keeps recipients that can read a resource they subscribed through", async () => {
    const resolver: NotificationResourceAccessResolver = {
      targetTypeIds: ["catalog.system"],
      filterReadable: async ({ principals }) =>
        new Map(
          principals.map((p) => [
            p.userId,
            new Set(p.userId === "a" ? ["sys-1"] : p.userId === "b" ? ["sys-2"] : []),
          ]),
        ),
    };
    const kept = await filterRecipientsByReadAccess({
      targetTypeId: "catalog.system",
      viaResourceKeys: new Map([
        ["a", new Set(["sys-1"])],
        // b can read sys-2 but subscribed only via sys-1: dropped.
        ["b", new Set(["sys-1"])],
        ["c", new Set(["sys-1"])],
      ]),
      resolver,
    });
    expect(kept).toEqual(["a"]);
  });

  it("keeps everyone without a resolver", async () => {
    const kept = await filterRecipientsByReadAccess({
      targetTypeId: "satellite.satellite",
      viaResourceKeys: new Map([["a", new Set(["x"])]]),
      resolver: undefined,
    });
    expect(kept).toEqual(["a"]);
  });
});

describe("resource access registry", () => {
  it("only lets a plugin govern its own target types", () => {
    const registry = createNotificationResourceAccessRegistry();
    const resolver = catalogLikeResolver([]);
    expect(() =>
      registry.extensionPoint({ plugin: { pluginId: "evil" } as never })
        .registerResourceAccessResolver(resolver),
    ).toThrow(/not its own target type/);
    registry
      .extensionPoint({ plugin: { pluginId: "catalog" } as never })
      .registerResourceAccessResolver(resolver);
    expect(registry.get("catalog.system")).toBe(resolver);
  });
});

describe("readPrincipalOf", () => {
  it("maps services to the unfiltered marker and users to a principal", () => {
    expect(readPrincipalOf({ type: "service", pluginId: "x" })).toBe("service");
    expect(
      readPrincipalOf({ type: "user", id: "u1", accessRules: ["r"] }),
    ).toEqual({ userId: "u1", userType: "user", accessRules: ["r"] });
  });
});
