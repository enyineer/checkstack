import { describe, expect, it } from "bun:test";
import {
  createNotificationResourceAccessRegistry,
  readPrincipalOf,
  principalKey,
  type NotificationResourceAccessResolver,
} from "./resource-access";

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
    ).toThrow(/not its own target type/);
    registry
      .extensionPoint({ plugin: { pluginId: "catalog" } as never })
      .register(resolver);
    expect(registry.get("catalog.system")).toBe(resolver);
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
