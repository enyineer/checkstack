import { describe, expect, it } from "bun:test";
import { voiceSettingsPage } from "./settings";

describe("voice call settings", () => {
  it("lists the sections in the order a person sets calls up", () => {
    const sections = [...voiceSettingsPage.sections].toSorted(
      (a, b) => (a.order ?? 0) - (b.order ?? 0),
    );
    expect(sections.map(({ id, label }) => `${id}: ${label}`)).toEqual([
      "provider: Phone provider",
      "flows: Call flows",
      "speech: Voices",
      "pronunciations: Pronunciations",
      "assistant: Assistant",
      "retention: Call history",
    ]);
  });
});
