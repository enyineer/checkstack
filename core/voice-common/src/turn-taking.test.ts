import { describe, expect, it } from "bun:test";
import {
  endsUnfinished,
  heardText,
  isBackchannel,
  judgeHeard,
} from "./turn-taking";

const judge = (heard: string, more: Partial<Parameters<typeof judgeHeard>[0]> = {}) =>
  judgeHeard({ heard, spoken: [], phrases: [], locale: "de", ...more });

describe("backchannels", () => {
  it("knows the listening sounds of both languages", () => {
    for (const text of ["Mhm.", "Ja, ja", "okay", "äh"]) {
      expect(isBackchannel({ text, locale: "de-DE" })).toBe(true);
    }
    for (const text of ["uh huh", "Right.", "yeah okay"]) {
      expect(isBackchannel({ text, locale: "en" })).toBe(true);
    }
    expect(isBackchannel({ text: "ja aber seit wann", locale: "de" })).toBe(false);
    expect(isBackchannel({ text: "no", locale: "en" })).toBe(false);
  });
});

describe("unfinished sentences", () => {
  it("sees a trailing conjunction, article or filler", () => {
    expect(endsUnfinished({ text: "Was ist das Problem und", locale: "de" })).toBe(true);
    expect(endsUnfinished({ text: "because the", locale: "en" })).toBe(true);
    expect(endsUnfinished({ text: "äh,", locale: "de" })).toBe(true);
  });
  it("leaves finished sentences alone", () => {
    expect(endsUnfinished({ text: "Seit wann ist das so?", locale: "de" })).toBe(false);
    expect(endsUnfinished({ text: "acknowledge", locale: "en" })).toBe(false);
    expect(endsUnfinished({ text: "", locale: "en" })).toBe(false);
  });
});

describe("what a heard utterance is", () => {
  const prompt = "Sagen Sie, dass Sie sich darum kümmern.";
  const phrases = ["darum kümmern", "übernehme"];

  it("takes the call's own words for an echo, also garbled or partial", () => {
    for (const heard of [
      prompt,
      "sie sich darum kümmern",
      "darum kümmern",
      "dass sie sich darum kümmert",
      "kümmern",
    ]) {
      expect(judge(heard, { spoken: [prompt], phrases })).toBe("echo");
    }
  });

  it("takes nothing recognized for nothing, and a sound of agreement as such", () => {
    expect(judge("  ")).toBe("nothing");
    expect(judge("mhm")).toBe("backchannel");
  });

  it("counts a phrase of the step and a yes to a question", () => {
    expect(judge("ich übernehme", { phrases })).toBe("speech");
    expect(judge("ja", { yesNoAsked: true })).toBe("speech");
    expect(judge("ja", { phrases: ["ja"] })).toBe("speech");
    expect(judge("nein", {})).toBe("speech");
  });

  it("counts the person's own sentence", () => {
    expect(judge("und seit wann ist das so", { spoken: [prompt] })).toBe("speech");
  });

  it("does not let a phrase that only the echo holds through", () => {
    // Half the words are the person's, but the phrase is the call's own.
    expect(
      judge("moment bitte warte darum kümmern", { spoken: [prompt], phrases }),
    ).toBe("echo");
  });
});

describe("what was heard of an interrupted sentence", () => {
  const text = "Die API ist langsam. Seit zwölf Uhr steigen die Fehler.";
  it("cuts at the last whole sentence, else at the last whole word", () => {
    expect(heardText({ text, fraction: 0.7 })).toBe("Die API ist langsam.");
    expect(heardText({ text, fraction: 0.2 })).toBe("Die API ist");
    expect(heardText({ text, fraction: 0.16 })).toBe("Die API");
    expect(heardText({ text, fraction: 0 })).toBe("");
    expect(heardText({ text, fraction: 1 })).toBe(text);
  });
});
