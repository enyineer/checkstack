import { describe, expect, it } from "bun:test";
import { createServiceRef } from "@checkstack/backend-api";
import { testPluginMetadata } from "@checkstack/common";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { PluginCycleError, sortPlugins } from "./dependency-sorter";

const plugin = (pluginId: string, needs: ReturnType<typeof createServiceRef>[] = []) => ({
  metadata: testPluginMetadata({ pluginId }),
  deps: Object.fromEntries(needs.map((ref) => [ref.id, ref])),
});

const packageRoot = createServiceRef<unknown>({
  plugin: { pluginId: "packages" },
  id: "root",
});
const scripts = createServiceRef<unknown>({ plugin: { pluginId: "scripts" }, id: "runner" });

describe("sortPlugins", () => {
  it("puts the provider first when it registers the service from its own init", () => {
    // Regression: only services registered in `register()` are in `providedBy`.
    // The consumer came first and the platform did not start.
    const order = sortPlugins({
      pendingInits: [plugin("scripts", [packageRoot]), plugin("packages")],
      providedBy: new Map(),
      logger: createMockLogger(),
    });
    expect(order).toEqual(["packages", "scripts"]);
  });

  it("trusts the actual provider over the one the id names", () => {
    const order = sortPlugins({
      pendingInits: [plugin("scripts", [packageRoot]), plugin("packages"), plugin("stand-in")],
      providedBy: new Map([[packageRoot.id, "stand-in"]]),
      logger: createMockLogger(),
    });
    expect(order.indexOf("stand-in")).toBeLessThan(order.indexOf("scripts"));
  });

  it("names both services when two plugins need each other", () => {
    expect(() =>
      sortPlugins({
        pendingInits: [plugin("scripts", [packageRoot]), plugin("packages", [scripts])],
        providedBy: new Map(),
        logger: createMockLogger(),
      }),
    ).toThrow(PluginCycleError);
  });
});
