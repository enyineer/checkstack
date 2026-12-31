import { describe, expect, it } from "bun:test";
import { SpeechLibraryEntrySchema } from "@checkstack/voice-backend-api";
import {
  PREFERRED_PACKS,
  TINYASR_LIBRARY_PACKS,
  tinyasrEntry,
} from "./entries";
import { languageTagsOf, modelCodeFor } from "./languages";
import { TINYASR_MODEL_REVISION, TINYASR_PACKS } from "./pack-data";

const pack = (id: string) =>
  TINYASR_LIBRARY_PACKS.find((candidate) => candidate.id === id)!;

describe("the TinyASR library entry", () => {
  it("is a valid entry", () => {
    expect(SpeechLibraryEntrySchema.safeParse(tinyasrEntry).error).toBeUndefined();
  });

  it("offers all 38 packs with their 75 languages", () => {
    expect(TINYASR_PACKS).toHaveLength(38);
    expect(tinyasrEntry.meta.languages).toMatchObject({ kind: "many" });
  });

  it("pins every file to one revision, with its checksum and both sizes", () => {
    for (const artifact of tinyasrEntry.artifacts) {
      for (const source of Object.values(artifact.sources)) {
        expect(source.url).toContain(`/resolve/${TINYASR_MODEL_REVISION}/`);
        expect(source.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(artifact.unpackedBytes).toBeGreaterThan(source.size);
      }
      expect(Object.keys(artifact.sources)).toEqual([
        "linux-x64",
        "linux-arm64",
      ]);
    }
    const shas = tinyasrEntry.artifacts.map(
      (artifact) => artifact.sources["linux-x64"]!.sha256,
    );
    expect(new Set(shas).size).toBe(shas.length);
  });

  it("names packs by their languages", () => {
    expect(pack("fr-de").label).toBe("French and German");
    expect(pack("en-ru-uk").label).toBe("English, Russian, and Ukrainian");
  });

  it("has a first choice for every language several packs have", () => {
    const owners = new Map<string, string[]>();
    for (const item of TINYASR_LIBRARY_PACKS) {
      for (const language of item.languages) {
        owners.set(language, [...(owners.get(language) ?? []), item.id]);
      }
    }
    // "uz" also reads English, and is never the first choice for it.
    const shared = [...owners].filter(([, packs]) => packs.length > 1);
    expect(shared.map(([language]) => language).toSorted()).toEqual(
      Object.keys(PREFERRED_PACKS).toSorted(),
    );
    for (const [language, id] of Object.entries(PREFERRED_PACKS)) {
      expect(pack(id).preferredFor).toContain(language);
    }
  });
});

describe("language codes", () => {
  it("turns model codes into tags", () => {
    expect(
      languageTagsOf({
        codes: ["ar", "ar-EG", "no-Bokmål", "no-Nynorsk", "sr_latn"],
      }),
    ).toEqual(["ar", "nb", "nn"]);
  });

  it("asks a model for the closest code it has", () => {
    const code = (locale: string, id: string) =>
      modelCodeFor({
        locale,
        codes: TINYASR_PACKS.find((item) => item.id === id)!.codes,
      });
    expect(code("de-CH", "fr-de")).toBe("de");
    expect(code("ar-EG", "ar")).toBe("ar-EG");
    expect(code("ar-SA", "ar")).toBe("ar");
    expect(code("zh-TW", "zh")).toBe("zh-Hant");
    expect(code("zh", "zh")).toBe("zh-Hans");
    expect(code("no", "nl-sv-no-da-is-af")).toBe("no-Bokmål");
    expect(code("sr-Latn", "bg-sr-hr-bs-sl-mk")).toBe("sr_latn");
    expect(code("de", "en-ru-uk")).toBeUndefined();
  });

  it("can ask every pack for every language it offers", () => {
    for (const item of TINYASR_LIBRARY_PACKS) {
      const codes = TINYASR_PACKS.find((data) => data.id === item.id)!.codes;
      for (const language of item.languages) {
        expect(modelCodeFor({ locale: language, codes })).toBeDefined();
      }
    }
  });
});
