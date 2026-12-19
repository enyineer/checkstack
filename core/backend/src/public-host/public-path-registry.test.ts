import { describe, expect, it } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api";
import { createPublicPathRegistry } from "./public-path-registry";

const plugin = (pluginId: string) => ({ pluginId }) as never;

describe("createPublicPathRegistry", () => {
  it("lists prefixes in registration order", () => {
    const registry = createPublicPathRegistry();
    registry
      .extensionPoint({ plugin: plugin("status-page") })
      .register({ pathPrefix: "/statuspage/view" });
    registry
      .extensionPoint({ plugin: plugin("other") })
      .register({ pathPrefix: "/other/view" });
    expect(registry.prefixes()).toEqual(["/statuspage/view", "/other/view"]);
  });

  it("throws when a second plugin claims the same prefix, naming both", () => {
    const registry = createPublicPathRegistry();
    registry
      .extensionPoint({ plugin: plugin("status-page") })
      .register({ pathPrefix: "/statuspage/view" });
    expect(() =>
      registry
        .extensionPoint({ plugin: plugin("evil") })
        .register({ pathPrefix: "/statuspage/view" }),
    ).toThrow(/status-page.*evil|evil.*status-page/);
  });

  it("drops an uninstalled plugin's prefixes only", () => {
    const registry = createPublicPathRegistry();
    registry
      .extensionPoint({ plugin: plugin("status-page") })
      .register({ pathPrefix: "/statuspage/view" });
    registry
      .extensionPoint({ plugin: plugin("other") })
      .register({ pathPrefix: "/other/view" });
    unregisterAllRegistriesByOwner({ pluginId: "status-page" });
    expect(registry.prefixes()).toEqual(["/other/view"]);
  });

  it("lets only the owner unregister a prefix", () => {
    const registry = createPublicPathRegistry();
    const owner = registry.extensionPoint({ plugin: plugin("status-page") });
    owner.register({ pathPrefix: "/statuspage/view" });
    registry
      .extensionPoint({ plugin: plugin("other") })
      .unregister({ pathPrefix: "/statuspage/view" });
    expect(registry.prefixes()).toEqual(["/statuspage/view"]);
    owner.unregister({ pathPrefix: "/statuspage/view" });
    expect(registry.prefixes()).toEqual([]);
  });
});
