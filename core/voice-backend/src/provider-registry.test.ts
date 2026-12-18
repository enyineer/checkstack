import { afterEach, describe, expect, it } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api";
import { Versioned } from "@checkstack/common";
import type { VoiceProvider } from "@checkstack/voice-backend-api";
import { z } from "zod";
import { createProviderRegistry } from "./provider-registry";

const provider = (id: string): VoiceProvider => ({
  id,
  displayName: id,
  config: new Versioned({ version: 1, schema: z.object({}) }),
  placeCall: async () => {},
});

describe("provider registry", () => {
  afterEach(() => {
    for (const pluginId of ["voice-sip", "voice-twilio", "rogue"])
      unregisterAllRegistriesByOwner({ pluginId });
  });

  it("serves providers under their qualified id, sorted", () => {
    const registry = createProviderRegistry();
    registry.register({
      provider: provider("twilio"),
      owner: { pluginId: "voice-twilio" },
    });
    registry.register({
      provider: provider("sip"),
      owner: { pluginId: "voice-sip" },
    });
    expect(registry.list().map((p) => p.id)).toEqual([
      "voice-sip.sip",
      "voice-twilio.twilio",
    ]);
    expect(registry.get("voice-sip.sip")?.id).toBe("voice-sip.sip");
    expect(registry.get("sip")).toBeUndefined();
  });

  it("rejects a duplicate id and names both plugins", () => {
    const registry = createProviderRegistry();
    registry.register({
      provider: provider("sip"),
      owner: { pluginId: "voice-sip" },
    });
    expect(() =>
      registry.register({
        provider: provider("sip"),
        owner: { pluginId: "voice-sip" },
      }),
    ).toThrow(/Duplicate voice.provider "voice-sip.sip"/);
  });

  it("two plugins may use the same local id: the qualified ids differ", () => {
    const registry = createProviderRegistry();
    registry.register({
      provider: provider("sip"),
      owner: { pluginId: "voice-sip" },
    });
    registry.register({
      provider: provider("sip"),
      owner: { pluginId: "rogue" },
    });
    expect(registry.list().map((p) => p.id)).toEqual([
      "rogue.sip",
      "voice-sip.sip",
    ]);
  });

  it("rejects an invalid local id naming the plugin", () => {
    const registry = createProviderRegistry();
    expect(() =>
      registry.register({
        provider: provider("Bad_Id"),
        owner: { pluginId: "rogue" },
      }),
    ).toThrow(/rogue/);
  });

  it("removes a plugin's providers when it is uninstalled", () => {
    const registry = createProviderRegistry();
    registry.register({
      provider: provider("twilio"),
      owner: { pluginId: "voice-twilio" },
    });
    unregisterAllRegistriesByOwner({ pluginId: "voice-twilio" });
    expect(registry.list()).toEqual([]);
  });

  it("keeps the declared capabilities, so the platform decides by the flag and never by the id", () => {
    const registry = createProviderRegistry();
    registry.register({
      provider: {
        ...provider("sip"),
        capabilities: { usesPlatformSpeech: true, dtmf: true },
      },
      owner: { pluginId: "voice-sip" },
    });
    registry.register({
      provider: provider("twilio"),
      owner: { pluginId: "voice-twilio" },
    });
    expect(
      registry.get("voice-sip.sip")?.capabilities?.usesPlatformSpeech,
    ).toBe(true);
    expect(
      registry.get("voice-twilio.twilio")?.capabilities?.usesPlatformSpeech,
    ).not.toBe(true);
  });
});
