import { describe, expect, it } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import {
  createDefaultFilterRegistry,
  parseTemplate,
  render,
} from "@checkstack/template-engine";
import { createPluginFilterRegistry } from "./plugin-filter-registry";

const shout = ({ value }: { value: unknown; args: readonly unknown[] }) =>
  String(value).toUpperCase() + "!";

function setup() {
  return createPluginFilterRegistry({
    builtins: createDefaultFilterRegistry(),
  });
}

describe("plugin filter registry", () => {
  it("qualifies a contributed filter with the plugin id and serves built-ins", () => {
    const registry = setup();
    registry.contribute({
      owner: { pluginId: "alpha" },
      definition: { id: "shout", label: "Test label", filter: shout },
    });
    expect(registry.get("alpha.shout")?.("hi")).toBe("HI!");
    // The unqualified name never resolves: no plugin can squat a global name.
    expect(registry.has("shout")).toBe(false);
    expect(registry.has("upper")).toBe(true);
    expect(registry.list()).toContain("alpha.shout");
  });

  it("two plugins may use the same local id without colliding", () => {
    const registry = setup();
    registry.contribute({
      owner: { pluginId: "alpha-same" },
      definition: { id: "shout", label: "Test label", filter: shout },
    });
    registry.contribute({
      owner: { pluginId: "beta-same" },
      definition: { id: "shout", label: "Test label", filter: () => "beta" },
    });
    expect(registry.get("alpha-same.shout")?.("x")).toBe("X!");
    expect(registry.get("beta-same.shout")?.("x")).toBe("beta");
  });

  it("throws on a duplicate id from the same plugin id, naming both contributors", () => {
    const registry = setup();
    registry.contribute({
      owner: { pluginId: "alpha-dup" },
      definition: { id: "shout", label: "Test label", filter: shout },
    });
    expect(() =>
      registry.contribute({
        owner: { pluginId: "alpha-dup" },
        definition: { id: "shout", label: "Test label", filter: shout },
      }),
    ).toThrow(/alpha-dup/);
  });

  it("refuses to shadow a built-in filter", () => {
    const registry = setup();
    expect(() =>
      registry.contribute({
        owner: { pluginId: "alpha" },
        definition: { id: "upper", label: "Test label", filter: shout },
      }),
    ).toThrow(/built-in/);
  });

  it("resolves a retired local id through aliases", () => {
    const registry = setup();
    registry.contribute({
      owner: { pluginId: "alpha-alias" },
      definition: { id: "scream", label: "Test label", aliases: ["shout"], filter: shout },
    });
    expect(registry.get("alpha-alias.shout")?.("a")).toBe("A!");
  });

  it("renders a qualified filter with a hyphenated plugin id in a template", () => {
    const registry = setup();
    registry.contribute({
      owner: { pluginId: "my-plugin" },
      definition: { id: "shout", label: "Test label", filter: shout },
    });
    const out = render(
      parseTemplate("{{ name | my-plugin.shout }}"),
      { name: "ada" },
      { filters: registry },
    );
    expect(out).toBe("ADA!");
  });

  it("drops a plugin's filters on uninstall and leaves others", () => {
    const registry = setup();
    registry.contribute({
      owner: { pluginId: "alpha-filters-uninstall" },
      definition: { id: "shout_a", label: "Test label", filter: shout },
    });
    registry.contribute({
      owner: { pluginId: "beta-filters-uninstall" },
      definition: { id: "shout_b", label: "Test label", filter: shout },
    });
    unregisterAllRegistriesByOwner({ pluginId: "alpha-filters-uninstall" });
    expect(registry.has("alpha-filters-uninstall.shout_a")).toBe(false);
    expect(registry.has("beta-filters-uninstall.shout_b")).toBe(true);
  });
});
