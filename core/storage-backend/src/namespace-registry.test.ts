import { describe, expect, it } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import {
  createNamespaceRegistry,
  isNamespaceOwnedBy,
} from "./namespace-registry";
import { createHarness } from "./test-support/harness";
import { createMemoryAdapter } from "./test-support/memory";

const definition = (id: string) => ({
  id,
  label: "Things",
  sizeClass: "small" as const,
  description: "things",
});

describe("storage namespace ownership", () => {
  it("accepts the plugin's own id and ids that start with it", () => {
    expect(
      isNamespaceOwnedBy({ namespaceId: "voice", pluginId: "voice" }),
    ).toBe(true);
    expect(
      isNamespaceOwnedBy({ namespaceId: "voice-speech", pluginId: "voice" }),
    ).toBe(true);
    expect(
      isNamespaceOwnedBy({
        namespaceId: "script-packages",
        pluginId: "script-packages",
      }),
    ).toBe(true);
    expect(
      isNamespaceOwnedBy({ namespaceId: "voicemail", pluginId: "voice" }),
    ).toBe(false);
    expect(
      isNamespaceOwnedBy({ namespaceId: "oncall-clips", pluginId: "voice" }),
    ).toBe(false);
  });

  it("rejects a namespace that belongs to another plugin's namespace", () => {
    const registry = createNamespaceRegistry();
    expect(() =>
      registry.register({
        definition: definition("voice-speech"),
        owner: { pluginId: "oncall" },
      }),
    ).toThrow(/oncall.*voice-speech/s);
  });

  it("throws when two plugins claim the same namespace, naming both", () => {
    const registry = createNamespaceRegistry();
    registry.register({
      definition: definition("voice-speech"),
      owner: { pluginId: "voice" },
    });
    expect(() =>
      registry.register({
        definition: definition("voice-speech"),
        owner: { pluginId: "voice" },
      }),
    ).toThrow(/registered it twice/);
    // A second plugin whose id is a prefix of the first's namespace owner is
    // still refused as a duplicate, naming both.
    const other = createNamespaceRegistry();
    other.register({
      definition: definition("voice-speech"),
      owner: { pluginId: "voice" },
    });
    expect(() =>
      other.register({
        definition: definition("voice-speech"),
        owner: { pluginId: "voice-speech" },
      }),
    ).toThrow(/'voice' already registered it.*'voice-speech'/s);
  });

  it("removes a plugin's namespaces when it is uninstalled", () => {
    const registry = createNamespaceRegistry();
    registry.register({
      definition: definition("feature-a"),
      owner: { pluginId: "feature" },
    });
    registry.register({
      definition: definition("other-a"),
      owner: { pluginId: "other" },
    });
    unregisterAllRegistriesByOwner({ pluginId: "feature" });
    expect(registry.list().map((ns) => ns.id)).toEqual(["other-a"]);
    expect(registry.ownerOf("other-a")).toBe("other");
  });

  it("binds registerNamespace to the plugin the service was handed to", () => {
    const pg = createMemoryAdapter({ id: "postgres", defaultFor: ["small"] });
    const harness = createHarness({
      adapters: [pg.adapter],
      ownerPluginId: "voice",
    });
    harness.service.registerNamespace(definition("voice-speech"));
    expect(harness.namespaces.ownerOf("voice-speech")).toBe("voice");
    expect(() =>
      harness.service.registerNamespace(definition("oncall-clips")),
    ).toThrow(/can only register its own namespaces/);
  });
});
