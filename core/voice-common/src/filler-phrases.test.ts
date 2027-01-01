import { describe, expect, it } from "bun:test";
import { fillerAt, fillerPhrases, fillerTexts } from "./filler-phrases";

describe("filler phrases", () => {
  it("has four first and two longer phrases for every call language", () => {
    for (const locale of ["en", "de", "de-DE", "en-US"]) {
      const phrases = fillerPhrases({ locale });
      expect(phrases?.first).toHaveLength(4);
      expect(phrases?.longer).toHaveLength(2);
    }
  });

  it("only asks for time, so it fits a remark and 'please hang up' too", () => {
    for (const { text } of fillerTexts()) {
      expect(text).not.toMatch(/check|look|see|schau|sehe|nachsehen/iu);
    }
  });

  it("has only words with a vowel: a voice spells 'Mhm' or 'Hm' letter by letter", () => {
    for (const { text } of fillerTexts()) {
      for (const word of text.match(/\p{L}+/gu) ?? [])
        expect(word).toMatch(/[aeiouyäöü]/iu);
    }
  });

  it("has none for a language without a translation", () => {
    expect(fillerPhrases({ locale: "fr" })).toBeUndefined();
  });

  it("lists every phrase with its language, to be prepared ahead", () => {
    const texts = fillerTexts();
    expect(texts).toHaveLength(12);
    expect(texts.filter((entry) => entry.locale === "de")).toHaveLength(6);
  });

  it("never picks the same phrase twice in a row, and is stable per call", () => {
    const phrases = ["a", "b", "c", "d"];
    for (const callId of ["c1", "c2", crypto.randomUUID()]) {
      let previous: string | undefined;
      for (let said = 0; said < 12; said++) {
        const next = fillerAt({ phrases, callId, said });
        expect(next).not.toBe(previous);
        expect(fillerAt({ phrases, callId, said })).toBe(next!);
        previous = next;
      }
    }
  });

  it("starts different calls at different phrases", () => {
    const starts = new Set(
      Array.from({ length: 20 }, (_, index) =>
        fillerAt({ phrases: ["a", "b", "c", "d"], callId: `call-${index}`, said: 0 }),
      ),
    );
    expect(starts.size).toBeGreaterThan(1);
  });

  it("picks nothing from an empty list", () => {
    expect(fillerAt({ phrases: [], callId: "c", said: 0 })).toBeUndefined();
  });
});
