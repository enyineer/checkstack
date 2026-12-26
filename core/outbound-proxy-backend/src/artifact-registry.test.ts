import { describe, it, expect } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { createPinnedArtifactRegistry } from "./artifact-registry";

const plugin = (pluginId: string) => ({ pluginId }) as never;

describe("createPinnedArtifactRegistry", () => {
  it("records the owner of each provider and drops an uninstalled plugin's providers", () => {
    const registry = createPinnedArtifactRegistry();
    registry
      .extensionPoint({ plugin: plugin("voice-backend") })
      .register({ id: "models", label: "Test label", list: () => [] });
    registry
      .extensionPoint({ plugin: plugin("ai-backend") })
      .register({ id: "models", label: "Test label", list: () => [] });
    expect(registry.registrations().map((r) => r.owner)).toEqual([
      "voice-backend",
      "ai-backend",
    ]);
    expect(registry.registrations().map((r) => r.id)).toEqual([
      "voice-backend.models",
      "ai-backend.models",
    ]);

    unregisterAllRegistriesByOwner({ pluginId: "voice-backend" });
    expect(registry.registrations().map((r) => r.owner)).toEqual([
      "ai-backend",
    ]);
  });

  it("throws on a duplicate id", () => {
    const registry = createPinnedArtifactRegistry();
    const voice = registry.extensionPoint({ plugin: plugin("voice") });
    voice.register({ id: "models", label: "Test label", list: () => [] });
    expect(() => voice.register({ id: "models", label: "Test label", list: () => [] })).toThrow(
      /voice\.models/,
    );
  });
});
