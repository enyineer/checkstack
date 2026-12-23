import { describe, expect, it } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import type { EntityLinkProvider } from "@checkstack/embed-backend-api";
import { createEntityLinkProviderRegistry } from "./entity-links";

function provider(id: string): EntityLinkProvider {
  return {
    id,
    label: "Test provider",
    resolve: async () => ({ links: [], subjects: [] }),
    openUrl: async () => ({ url: "/" }),
  };
}

describe("createEntityLinkProviderRegistry", () => {
  it("throws on a duplicate provider from the same plugin", () => {
    const registry = createEntityLinkProviderRegistry();
    registry.register({
      owner: { pluginId: "backstage" },
      definition: provider("a"),
    });
    expect(() =>
      registry.register({
        owner: { pluginId: "backstage" },
        definition: provider("a"),
      }),
    ).toThrow(/Duplicate/);
  });

  it("drops a plugin's providers on uninstall and keeps the others", () => {
    const registry = createEntityLinkProviderRegistry();
    registry.register({ owner: { pluginId: "p1" }, definition: provider("a") });
    registry.register({ owner: { pluginId: "p2" }, definition: provider("a") });
    unregisterAllRegistriesByOwner({ pluginId: "p1" });
    expect(registry.list()).toHaveLength(1);
  });
});
