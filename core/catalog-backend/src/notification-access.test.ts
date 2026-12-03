import { describe, expect, it, mock } from "bun:test";
import {
  createCatalogNotificationAccessResolver,
  type CatalogNotificationAuthClient,
} from "./notification-access";

/**
 * Fake auth: `globalReaders` hold catalog.system.read (via a role); `private`
 * systems are readable only by `teamMembers`; every other system is
 * default-open to global readers.
 */
function fakeAuth({
  globalReaders,
  privateSystems,
  teamMembers,
}: {
  globalReaders: string[];
  privateSystems: string[];
  teamMembers: string[];
}) {
  const client = {
    filterUsersByAccessRule: mock(
      async ({ userIds, accessRule }: { userIds: string[]; accessRule: string }) =>
        accessRule === "catalog.system.read"
          ? userIds.filter((id) => globalReaders.includes(id))
          : [],
    ),
    listAccessibleObjectIds: mock(
      async ({
        userId,
        objectIds,
        hasGlobalAccess,
      }: {
        userId: string;
        objectIds: string[];
        hasGlobalAccess: boolean;
      }) =>
        objectIds.filter((id) =>
          privateSystems.includes(id) ? teamMembers.includes(userId) : hasGlobalAccess,
        ),
    ),
  };
  return client;
}

describe("catalog notification access resolver", () => {
  it("covers both catalog target types", () => {
    const resolver = createCatalogNotificationAccessResolver({
      authClient: fakeAuth({ globalReaders: [], privateSystems: [], teamMembers: [] }) as unknown as CatalogNotificationAuthClient,
    });
    expect([...resolver.targetTypeIds].sort()).toEqual(["catalog.group", "catalog.system"]);
  });

  it("at fan-out (rules unknown) looks up global readers in one batch and applies private grants", async () => {
    const auth = fakeAuth({
      globalReaders: ["reader", "team-reader"],
      privateSystems: ["private-sys"],
      teamMembers: ["team-reader"],
    });
    const resolver = createCatalogNotificationAccessResolver({
      authClient: auth as unknown as CatalogNotificationAuthClient,
    });
    const result = await resolver.filterReadable({
      targetTypeId: "catalog.system",
      principals: [
        { userId: "reader", userType: "user" },
        { userId: "team-reader", userType: "user" },
        { userId: "nobody", userType: "user" },
      ],
      resourceKeys: ["public-sys", "private-sys"],
    });
    expect([...(result.get("reader") ?? [])]).toEqual(["public-sys"]);
    expect([...(result.get("team-reader") ?? [])].sort()).toEqual(["private-sys", "public-sys"]);
    expect([...(result.get("nobody") ?? [])]).toEqual([]);
    // read + manage lookups, batched over all principals
    expect(auth.filterUsersByAccessRule).toHaveBeenCalledTimes(2);
  });

  it("on the request path uses the caller's known rules (no rule lookup)", async () => {
    const auth = fakeAuth({ globalReaders: [], privateSystems: [], teamMembers: [] });
    const resolver = createCatalogNotificationAccessResolver({
      authClient: auth as unknown as CatalogNotificationAuthClient,
    });
    const result = await resolver.filterReadable({
      targetTypeId: "catalog.system",
      principals: [{ userId: "u1", userType: "user", accessRules: ["catalog.system.read"] }],
      resourceKeys: ["sys-1"],
    });
    expect(auth.filterUsersByAccessRule).not.toHaveBeenCalled();
    expect([...(result.get("u1") ?? [])]).toEqual(["sys-1"]);
    expect(auth.listAccessibleObjectIds).toHaveBeenCalledWith(
      expect.objectContaining({ objectType: "catalog.system", hasGlobalAccess: true }),
    );
  });

  it("treats manage as implying read", async () => {
    const auth = fakeAuth({ globalReaders: [], privateSystems: [], teamMembers: [] });
    const resolver = createCatalogNotificationAccessResolver({
      authClient: auth as unknown as CatalogNotificationAuthClient,
    });
    await resolver.filterReadable({
      targetTypeId: "catalog.group",
      principals: [{ userId: "m", userType: "user", accessRules: ["catalog.group.manage"] }],
      resourceKeys: ["g-1"],
    });
    expect(auth.listAccessibleObjectIds).toHaveBeenCalledWith(
      expect.objectContaining({ objectType: "catalog.group", hasGlobalAccess: true }),
    );
  });
});
