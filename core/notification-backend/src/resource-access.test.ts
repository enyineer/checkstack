import { principalKey, type NotificationResourceAccessResolver } from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { createNotificationResourceAccessRegistry, readPrincipalOf } from "./resource-access";

function catalogLikeResolver(readable: string[]): NotificationResourceAccessResolver {
  return {
    targetTypeIds: ["catalog.system", "catalog.group"],
    filterReadable: async ({ principals, resourceKeys }) =>
      new Map(
        principals.map((p) => [principalKey(p), new Set(resourceKeys.filter((k) => readable.includes(k)))]),
      ),
  };
}

describe("resource access registry", () => {
  it("only lets a plugin govern its own target types", () => {
    const registry = createNotificationResourceAccessRegistry();
    const resolver = catalogLikeResolver([]);
    expect(() =>
      registry.extensionPoint({ plugin: { pluginId: "evil" } as never })
        .register(resolver),
    ).toThrow(/namespace of plugin 'catalog'/);
    registry
      .extensionPoint({ plugin: { pluginId: "catalog" } as never })
      .register(resolver);
    expect(registry.get("catalog.system")).toBe(resolver);
  });

  it("throws when a second resolver governs the same target", () => {
    const registry = createNotificationResourceAccessRegistry();
    registry
      .extensionPoint({ plugin: { pluginId: "catalog" } as never })
      .register(catalogLikeResolver([]));
    expect(() =>
      registry
        .extensionPoint({ plugin: { pluginId: "catalog" } as never })
        .register(catalogLikeResolver([])),
    ).toThrow(/catalog.*registered it twice/);
  });

  it("drops an uninstalled plugin's resolvers", () => {
    const registry = createNotificationResourceAccessRegistry();
    registry
      .extensionPoint({ plugin: { pluginId: "catalog" } as never })
      .register(catalogLikeResolver([]));
    registry
      .extensionPoint({ plugin: { pluginId: "incident" } as never })
      .register({ ...catalogLikeResolver([]), targetTypeIds: ["incident.incident"] });
    unregisterAllRegistriesByOwner({ pluginId: "catalog" });
    expect(registry.get("catalog.system")).toBeUndefined();
    expect(registry.get("catalog.group")).toBeUndefined();
    expect(registry.get("incident.incident")).toBeDefined();
  });
});

describe("readPrincipalOf", () => {
  it("maps services to the unfiltered marker and users to a principal", () => {
    expect(readPrincipalOf({ type: "service", pluginId: "x" })).toBe("service");
    expect(
      readPrincipalOf({ type: "user", id: "u1", accessRules: ["r"] }),
    ).toEqual({ kind: "user", userId: "u1", userType: "user", accessRules: ["r"] });
  });
});
