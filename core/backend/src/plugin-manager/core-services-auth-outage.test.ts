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
