import { describe, expect, test } from "bun:test";
import { cardinalDe, yearWordsDe } from "./german-numbers";
import { normalizeSpokenText } from "./text-normalize";

const de = (text: string) => normalizeSpokenText({ text, locale: "de" });

describe("German numbers", () => {
  test.each([
    [0, "null"],
    [1, "eins"],
    [21, "einundzwanzig"],
    [101, "einhunderteins"],
    [503, "fünfhundertdrei"],
    [1204, "eintausendzweihundertvier"],
    [21_000, "einundzwanzigtausend"],
    [2_000_001, "zwei Millionen eins"],
  ])("%i", (n, words) => {
    expect(cardinalDe({ n })).toBe(words);
  });
  test("years", () => {
    expect(yearWordsDe({ year: 2026 })).toBe("zweitausendsechsundzwanzig");
    expect(yearWordsDe({ year: 1999 })).toBe(
      "neunzehnhundertneunundneunzig",
    );
  });
});

describe("German speech normalization", () => {
  test("a clock time is said once with 'Uhr'", () => {
    expect(de("seit 14:35 Uhr")).toBe("seit vierzehn Uhr fünfunddreißig");
    expect(de("um 1:00")).toBe("um ein Uhr");
  });
  test("dates, with the ending the preposition asks for", () => {
    expect(de("am 3.12.2026")).toBe(
      "am dritten Dezember zweitausendsechsundzwanzig",
    );
    expect(de("2026-03-01")).toBe(
      "erster März zweitausendsechsundzwanzig",
    );
  });
  test("acronyms, hyphenated names and status codes", () => {
    expect(de("HTTP 503 auf db-1")).toBe(
      "H T T P fünfhundertdrei auf db eins",
    );
    expect(de("HTTP-Prüfung")).toBe("H T T P Prüfung");
    expect(de("Die API von DB")).toBe("Die A P I von D B");
  });
  test("units, percent, decimals and thousands", () => {
    expect(de("95 % seit 1 min, 2,5 GB")).toBe(
      "fünfundneunzig Prozent seit eine Minute, zwei Komma fünf Gigabyte",
    );
    expect(de("12.500 ms")).toBe("zwölftausendfünfhundert Millisekunden");
    expect(de("Version 1.2.3")).toBe("Version eins Punkt zwei Punkt drei");
  });
  test("abbreviations and &", () => {
    expect(de("z. B. CPU & RAM")).toBe("zum Beispiel C P U und RAM");
  });
  test("host names are read with their dots", () => {
    expect(de("jellyfin.home.arpa ist nicht erreichbar.")).toBe(
      "jellyfin Punkt home Punkt arpa ist nicht erreichbar.",
    );
  });
  test("an abbreviation with a pronunciation of its own is not spelled out", () => {
    expect(
      normalizeSpokenText({ text: "SLO der API", locale: "de", keep: ["slo"] }),
    ).toBe("SLO der A P I");
  });
  test("phone numbers digit by digit", () => {
    expect(de("+49 151 23456")).toBe(
      "plus vier neun, eins fünf eins, zwei drei vier fünf sechs",
    );
  });
  test("English is unchanged for other locales", () => {
    expect(normalizeSpokenText({ text: "seit 14:35", locale: "en" })).toBe(
      "seit fourteen thirty five",
    );
  });
});
