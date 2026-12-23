import { describe, expect, it } from "bun:test";
import { coreServices } from "@checkstack/backend-api";
import { ServiceRegistry } from "../services/service-registry";
import { PluginHttpHandlers } from "./plugin-http-handlers";

/**
 * A plugin made for 0.x calls `registerHttpHandler(handler, path)`. It must
 * fail with the new form, not start and then fail every request.
 */
describe("registerHttpHandler called the 0.x way", () => {
  it("names the plugin and the new form", async () => {
    // The test preload replaces this module; the query loads the real one.
    const realModule = `${import.meta.dir}/core-services.ts?real`;
    const { registerCoreServices } = (await import(realModule)) as typeof import("./core-services");
    const registry = new ServiceRegistry();
    registerCoreServices({
      registry,
      pluginRpcRouters: new Map(),
      pluginHttpHandlers: new PluginHttpHandlers(),
      pluginContractRegistry: new Map(),
    });
    const rpc = await registry.get(coreServices.rpc, { pluginId: "acme" });
    const handler = async () => new Response("ok");
    expect(() => Reflect.apply(rpc.registerHttpHandler, rpc, [handler, "/hook"])).toThrow(
      "Plugin 'acme' calls registerHttpHandler(handler, path). Since Checkstack 1.0 it takes one object",
    );
    expect(() => rpc.registerHttpHandler({ handler, path: "/hook" })).not.toThrow();
  });
});
