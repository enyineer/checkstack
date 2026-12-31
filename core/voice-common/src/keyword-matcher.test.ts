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

  describe("refusals", () => {
    const defaults = [
      {
        id: "acknowledge",
        label: "Acknowledge",
        phrases: ["yes", "acknowledge", "I'm on it"],
      },
      { id: "decline", label: "Decline", phrases: ["no", "decline"] },
    ];
    const heard = (text: string) =>
      matchSpeech({ text, confidence: 0.9, rules: defaults })?.id;

    it.each([
      "No, I can't acknowledge this",
      "do not acknowledge",
      "Don't acknowledge",
      "I can\u2019t acknowledge it",
      "I cannot acknowledge",
      "yes and no",
      "I'm not sure, acknowledge?",
    ])("never takes %p for an acknowledgement", (text) => {
      expect(heard(text)).toBeUndefined();
    });

    it("still understands clear answers, also repeated ones", () => {
      expect(heard("Yes, yes, acknowledge")).toBe("acknowledge");
      expect(heard("yes yes")).toBe("acknowledge");
      expect(heard("No.")).toBe("decline");
      expect(heard("no no decline")).toBe("decline");
      expect(heard("please decline")).toBe("decline");
    });
  });
});

describe("German compounds heard as separate words", () => {
  const german = [
    { id: "escalate", label: "Escalate", phrases: ["weiterleiten"] },
    { id: "ack", label: "Ack", phrases: ["bestätigen", "ich übernehme"] },
    { id: "now", label: "Now", phrases: ["now"] },
  ];
  const heard = (text: string) =>
    matchSpeech({ text, confidence: 0.9, rules: german })?.id;

  it("matches a split compound", () => {
    expect(heard("Weiter leiten.")).toBe("escalate");
    expect(heard("Bitte weiter leiten")).toBe("escalate");
    expect(heard("Wei ter leiten")).toBe("escalate");
    expect(heard("Weiterleiten")).toBe("escalate");
  });

  it("still does not match other words, short phrases or negations", () => {
    expect(heard("weiter so")).toBeUndefined();
    expect(heard("sie leiten weiter")).toBeUndefined();
    expect(heard("no w")).toBeUndefined();
    expect(heard("nicht weiter leiten, not")).toBeUndefined();
  });
});
