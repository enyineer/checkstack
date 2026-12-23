import { describe, expect, it } from "bun:test";
import {
  SpeechLanguagesSchema,
  SpeechLibraryEntryMetaSchema,
  SpeechLibraryVoiceSchema,
  filterEntriesByLanguage,
  variantOffering,
  filterVoicesByLanguage,
  groupVoicesByLanguage,
  languageName,
  languageOptions,
  languagesSummary,
  type SpeechLanguages,
} from "./index";
import { baseLanguage, languagesMatch } from "./speech-languages";

const tags = (...list: string[]): SpeechLanguages => ({
  kind: "tags",
  tags: list,
});

describe("SpeechLanguagesSchema", () => {
  it("round-trips the three forms", () => {
    for (const value of [
      tags("en-US", "en-GB"),
      { kind: "many", count: 100, tags: ["de", "fr"] },
      { kind: "many", tags: [] },
      { kind: "depends" },
    ]) {
      expect(SpeechLanguagesSchema.parse(value)).toEqual(value as never);
    }
  });

  it("refuses free text: a name is not a tag", () => {
    expect(SpeechLanguagesSchema.safeParse(tags("English (US)")).success).toBe(
      false,
    );
    expect(SpeechLanguagesSchema.safeParse(["English"]).success).toBe(false);
    expect(SpeechLanguagesSchema.safeParse(tags()).success).toBe(false);
  });

  it("a voice without a language (an older answer) still parses, as null", () => {
    const voice = SpeechLibraryVoiceSchema.parse({
      id: "af_heart",
      label: "Heart",
      description: "d",
      selected: true,
    });
    expect(voice.language).toBeNull();
  });

  it("is part of the entry metadata", () => {
    const meta = {
      id: "x",
      name: "X",
      kind: "tts",
      setup: "install",
      summary: "s",
      requirements: {
        cpuCores: 1,
        ramMb: 1,
        diskMb: 1,
        gpu: "none",
        arches: [],
      },
      latency: "fast",
      languages: tags("en"),
      cost: "Free",
      privacy: "p",
      pros: [],
      cons: [],
      licenses: [{ spdx: "MIT", scope: "x" }],
      installOnRequest: false,
    };
    expect(SpeechLibraryEntryMetaSchema.safeParse(meta).success).toBe(true);
    expect(
      SpeechLibraryEntryMetaSchema.safeParse({
        ...meta,
        languages: ["English"],
      }).success,
    ).toBe(false);
  });
});

describe("language names", () => {
  it("names a tag in the language of the viewer, never as a raw tag", () => {
    expect(languageName({ tag: "en-GB", uiLocale: "en" })).toBe(
      "British English",
    );
    expect(languageName({ tag: "en-US", uiLocale: "en" })).toBe(
      "American English",
    );
    expect(languageName({ tag: "de", uiLocale: "en" })).toBe("German");
    expect(languageName({ tag: "de", uiLocale: "de" })).toBe("Deutsch");
    expect(languageName({ tag: "zzzz", uiLocale: "en" })).toBe(
      "Language (zzzz)",
    );
  });

  it("summarizes each form for a card", () => {
    expect(
      languagesSummary({ languages: tags("en-US", "en-GB"), uiLocale: "en" }),
    ).toBe("American English, British English");
    expect(
      languagesSummary({
        languages: { kind: "many", count: 100, tags: [] },
        uiLocale: "en",
      }),
    ).toBe("100+ languages");
    expect(
      languagesSummary({
        languages: { kind: "many", tags: [] },
        uiLocale: "en",
      }),
    ).toBe("Many languages");
    expect(
      languagesSummary({ languages: { kind: "depends" }, uiLocale: "en" }),
    ).toBe("Depends on the model you run");
  });

  it("takes the base language of a tag", () => {
    expect(baseLanguage({ tag: "pt-BR" })).toBe("pt");
    expect(baseLanguage({ tag: "en" })).toBe("en");
  });
});

describe("filtering by language", () => {
  const kokoro = {
    meta: { languages: tags("en-US", "en-GB") },
    voices: [{ language: "en-US" }, { language: "en-GB" }],
  };
  const german = { meta: { languages: tags("de") }, voices: [] };
  const anything = {
    meta: { languages: { kind: "many", tags: [] } as SpeechLanguages },
    voices: [],
  };
  const depends = {
    meta: { languages: { kind: "depends" } as SpeechLanguages },
    voices: [],
  };
  const entries = [kokoro, german, anything, depends];

  it("matches by base language, so en covers en-GB", () => {
    expect(languagesMatch({ languages: tags("en-GB"), language: "en" })).toBe(
      true,
    );
    expect(languagesMatch({ languages: tags("en-GB"), language: "de" })).toBe(
      false,
    );
  });

  it("keeps entries that speak the language, and those that may speak any", () => {
    expect(filterEntriesByLanguage({ entries, language: "de" })).toEqual([
      german,
      anything,
      depends,
    ]);
    expect(filterEntriesByLanguage({ entries, language: "en" })).toEqual([
      kokoro,
      anything,
      depends,
    ]);
  });

  it("an empty filter keeps everything", () => {
    expect(filterEntriesByLanguage({ entries, language: undefined })).toEqual(
      entries,
    );
    expect(filterEntriesByLanguage({ entries, language: "" })).toEqual(entries);
  });

  it("an entry matches through the language of one of its voices", () => {
    const viaVoice = {
      meta: { languages: { kind: "depends" } as SpeechLanguages },
      voices: [{ language: "fr-FR" }],
    };
    expect(
      filterEntriesByLanguage({ entries: [viaVoice, german], language: "fr" }),
    ).toEqual([viaVoice]);
  });

  it("offers the languages present, once each and sorted by name", () => {
    expect(
      languageOptions({
        sources: [
          { languages: tags("en-US", "en-GB") },
          { languages: tags("de"), voices: [{ language: "fr-FR" }] },
          { languages: { kind: "depends" } },
        ],
        uiLocale: "en",
      }),
    ).toEqual(
      [
        { value: "fr", name: "French" },
        { value: "de", name: "German" },
        { value: "en", name: "English" },
      ].toSorted((a, b) => a.name.localeCompare(b.name)),
    );
  });

  it("filters voices to a language but keeps the one in use and unlabeled ones", () => {
    const voices = [
      { id: "a", language: "en-US", selected: false },
      { id: "b", language: "en-GB", selected: false },
      { id: "c", language: "de-DE", selected: true },
      { id: "d", language: null, selected: false },
    ];
    expect(
      filterVoicesByLanguage({ voices, language: "en" }).map((v) => v.id),
    ).toEqual(["a", "b", "c", "d"]);
    expect(
      filterVoicesByLanguage({ voices, language: "de" }).map((v) => v.id),
    ).toEqual(["c", "d"]);
  });
});

describe("languages another variant offers", () => {
  const variants = [
    {
      id: "en",
      label: "English",
      languages: tags("en-US", "en-GB"),
      selected: true,
    },
    {
      id: "multi",
      label: "Multilingual",
      languages: tags("en-US", "es", "fr-FR"),
      selected: false,
    },
  ];
  const kokoro = {
    meta: { languages: tags("en-US", "en-GB") },
    voices: [{ language: "en-US" }],
    variants,
  };
  it("keeps the entry for a language only an unused variant offers, and names that variant", () => {
    expect(
      filterEntriesByLanguage({ entries: [kokoro], language: "es" }),
    ).toHaveLength(1);
    expect(variantOffering({ entry: kokoro, language: "es" })?.label).toBe(
      "Multilingual",
    );
    expect(
      filterEntriesByLanguage({ entries: [kokoro], language: "ja" }),
    ).toHaveLength(0);
  });
  it("names no variant for a language the entry offers now", () => {
    expect(variantOffering({ entry: kokoro, language: "en" })).toBeUndefined();
    expect(
      variantOffering({ entry: kokoro, language: undefined }),
    ).toBeUndefined();
  });
  it("offers the languages of every variant as filter options", () => {
    const options = languageOptions({
      sources: [
        { languages: kokoro.meta.languages, voices: kokoro.voices, variants },
      ],
    });
    expect(options.map((option) => option.value).sort()).toEqual([
      "en",
      "es",
      "fr",
    ]);
  });
});

describe("grouping voices", () => {
  it("groups by dialect in first-seen order, with a readable heading", () => {
    const groups = groupVoicesByLanguage({
      uiLocale: "en",
      voices: [
        { id: "a", language: "en-US" },
        { id: "b", language: "en-GB" },
        { id: "c", language: "en-US" },
        { id: "d" },
      ],
    });
    expect(
      groups.map((g) => [g.language, g.name, g.voices.map((v) => v.id)]),
    ).toEqual([
      ["en-US", "American English", ["a", "c"]],
      ["en-GB", "British English", ["b"]],
      [null, "Other voices", ["d"]],
    ]);
  });

  it("yields a single group for a model of one language", () => {
    expect(
      groupVoicesByLanguage({
        voices: [{ language: "en-US" }, { language: "en-US" }],
      }),
    ).toHaveLength(1);
  });
});
