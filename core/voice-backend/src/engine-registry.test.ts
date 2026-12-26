import { afterEach, describe, expect, it } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { createEngineRegistry } from "./engine-registry";

const engine = (id: string) => ({ id, displayName: id });

describe("engine registry", () => {
  afterEach(() => {
    for (const pluginId of ["speech-a", "speech-b"])
      unregisterAllRegistriesByOwner({ pluginId });
  });

  it("serves engines under their qualified id", () => {
    const registry = createEngineRegistry<ReturnType<typeof engine>>({
      name: "voice.ttsEngine",
    });
    registry.register({
      engine: engine("flite"),
      owner: { pluginId: "speech-a" },
    });
    expect(registry.list().map((e) => e.id)).toEqual(["speech-a.flite"]);
    expect(registry.get("speech-a.flite")?.id).toBe("speech-a.flite");
    expect(registry.get("flite")).toBeUndefined();
  });

  it("throws on a duplicate naming both plugins, allows the same local id elsewhere", () => {
    const registry = createEngineRegistry<ReturnType<typeof engine>>({
      name: "voice.ttsEngine",
    });
    registry.register({ engine: engine("x"), owner: { pluginId: "speech-a" } });
    registry.register({ engine: engine("x"), owner: { pluginId: "speech-b" } });
    expect(() =>
      registry.register({
        engine: engine("x"),
        owner: { pluginId: "speech-a" },
      }),
    ).toThrow(/registered it twice/);
    expect(registry.size).toBe(2);
  });

  it("removes a plugin's engines on uninstall", () => {
    const registry = createEngineRegistry<ReturnType<typeof engine>>({
      name: "voice.speechToText",
    });
    registry.register({ engine: engine("x"), owner: { pluginId: "speech-a" } });
    unregisterAllRegistriesByOwner({ pluginId: "speech-a" });
    expect(registry.size).toBe(0);
  });
});
