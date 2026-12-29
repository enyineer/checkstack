import { describe, expect, it, vi } from "bun:test";
import { coreServices } from "@checkstack/backend-api";
import { ServiceRegistry } from "../services/service-registry";
import { PluginHttpHandlers } from "./plugin-http-handlers";

/**
 * When the auth plugin cannot answer, a team-access question must fail, never
 * be answered "yes": the type-scoped gate and the command palette both decide
 * on `hasAnyTypeGrant`.
 */
describe("team access while the auth plugin is unreachable", () => {
  const authWith = async (authClient: unknown) => {
    const { registerCoreServices } = await vi.importActual<typeof import("./core-services")>("./core-services");
    const registry = new ServiceRegistry();
    registerCoreServices({
      registry,
      pluginRpcRouters: new Map(),
      pluginHttpHandlers: new PluginHttpHandlers(),
      pluginContractRegistry: new Map(),
    });
    registry.registerFactory(coreServices.rpcClient, () => ({ forPlugin: () => authClient as never }));
    return registry.get(coreServices.auth, { pluginId: "widget" });
  };
  const listing = {
    userId: "u1",
    userType: "user",
    objectType: "widget.widget",
    action: "read",
    hasGlobalAccess: false,
  } as const;

  it("listAccessibleObjectIds rejects instead of reporting that nothing is accessible", async () => {
    const auth = await authWith({
      listAccessibleObjectIds: () => Promise.reject(new Error("auth is unreachable")),
    });
    await expect(
      auth.listAccessibleObjectIds({ ...listing, objectIds: ["w1"] }),
    ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
  });

  it("resolveReadScope rejects instead of reporting an empty list", async () => {
    const auth = await authWith({
      resolveReadScope: () => Promise.reject(new Error("auth is unreachable")),
    });
    await expect(auth.resolveReadScope(listing)).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
  });

  it("listAccessibleObjectIds asks for a long list in parts and joins the answers", async () => {
    const sizes: number[] = [];
    const auth = await authWith({
      listAccessibleObjectIds: async ({ objectIds }: { objectIds: string[] }) => {
        sizes.push(objectIds.length);
        return objectIds;
      },
    });
    const objectIds = Array.from({ length: 1201 }, (_, i) => `w${i}`);
    const readable = await auth.listAccessibleObjectIds({ ...listing, objectIds });
    expect(readable.toSorted()).toEqual(objectIds.toSorted());
    expect(sizes.toSorted((a, b) => b - a)).toEqual([500, 500, 201]);
  });

  it("hasAnyTypeGrant rejects instead of reporting a grant", async () => {
    // The test preload replaces this module; this loads the real one.
    const { registerCoreServices } = await vi.importActual<typeof import("./core-services")>("./core-services");
    const registry = new ServiceRegistry();
    registerCoreServices({
      registry,
      pluginRpcRouters: new Map(),
      pluginHttpHandlers: new PluginHttpHandlers(),
      pluginContractRegistry: new Map(),
    });
    const down = new Proxy(
      {},
      { get: () => () => Promise.reject(new Error("auth is unreachable")) },
    );
    registry.registerFactory(coreServices.rpcClient, () => ({ forPlugin: () => down as never }));
    const auth = await registry.get(coreServices.auth, { pluginId: "widget" });
    await expect(
      auth.hasAnyTypeGrant({
        userId: "u1",
        userType: "user",
        objectType: "widget.widget",
        action: "read",
      }),
    ).rejects.toThrow("auth is unreachable");
  });
});
