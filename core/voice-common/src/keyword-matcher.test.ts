import { describe, expect, it } from "bun:test";
import { matchSpeech, normalizeSpeech } from "./keyword-matcher";

const rules = [
  { id: "yes", label: "Yes", phrases: ["yes", "acknowledge", "I'm on it"] },
  { id: "no", label: "No", phrases: ["no", "not now", "can't"] },
];

describe("matchSpeech", () => {
  it("normalizes case and punctuation", () => {
    expect(normalizeSpeech({ text: "  Yes!!  I'm   ON it. " })).toBe(
      "yes i'm on it",
    );
  });

  it("matches whole words only", () => {
    expect(matchSpeech({ text: "Yes", confidence: 1, rules })?.id).toBe("yes");
    expect(
      matchSpeech({ text: "nobody", confidence: 1, rules }),
    ).toBeUndefined();
    expect(
      matchSpeech({ text: "I know", confidence: 1, rules }),
    ).toBeUndefined();
  });

  it("prefers the longest matching phrase", () => {
    const both = [
      { id: "later", label: "Later", phrases: ["now"] },
      { id: "no", label: "No", phrases: ["not now"] },
    ];
    expect(
      matchSpeech({ text: "not now please", confidence: 1, rules: both })?.id,
    ).toBe("no");
  });

  it("matches inside a longer sentence", () => {
    expect(
      matchSpeech({ text: "okay I'm on it, thanks", confidence: 0.8, rules })
        ?.id,
    ).toBe("yes");
  });

  it("returns nothing below the confidence floor, for empty text or no rules", () => {
    expect(
      matchSpeech({ text: "yes", confidence: 0.05, rules }),
    ).toBeUndefined();
    expect(matchSpeech({ text: "   ", confidence: 1, rules })).toBeUndefined();
    expect(
      matchSpeech({ text: "yes", confidence: 1, rules: [] }),
    ).toBeUndefined();
  });
});
