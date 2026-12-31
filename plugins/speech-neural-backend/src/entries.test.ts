import { describe, expect, it } from "bun:test";
import { SpeechLibraryEntrySchema } from "@checkstack/voice-backend-api";
import { kittenEntry, kokoroEntry, kokoroGermanEntry } from "./entries";
import { KITTEN_VOICES, KOKORO_VOICES, kokoroPhonemizerOf } from "./models";

describe("the natural voices (Kokoro, Kitten TTS)", () => {
  const MODEL_ENTRIES = [kokoroEntry, kittenEntry];
  const PERMISSIVE_NEURAL = new Set(["Apache-2.0", "MIT"]);

  it("every file and every license of a model voice is permissive: Apache-2.0 or MIT, never GPL", () => {
    for (const { meta, artifacts } of MODEL_ENTRIES) {
      expect(meta.installOnRequest).toBe(true);
      for (const license of meta.licenses)
        expect(PERMISSIVE_NEURAL.has(license.spdx)).toBe(true);
      for (const artifact of artifacts) {
        expect({
          entry: meta.id,
          file: artifact.id,
          license: PERMISSIVE_NEURAL.has(artifact.license.spdx),
        }).toEqual({
          entry: meta.id,
          file: artifact.id,
          license: true,
        });
        expect(artifact.license.url).toMatch(/^https:\/\//);
      }
      // The grapheme-to-phoneme library and the runtime are listed with their own licenses.
      expect(meta.licenses.map((license) => license.scope).join(" ")).toMatch(
        /Turns English text into sounds/,
      );
      expect(meta.licenses.map((license) => license.scope).join(" ")).toMatch(
        /Runs the voice model/,
      );
    }
  });

  it("pins every file to one immutable revision of the model repository, by checksum", () => {
    for (const { artifacts } of MODEL_ENTRIES) {
      for (const artifact of artifacts) {
        for (const source of Object.values(artifact.sources)) {
          expect(source.url).toMatch(
            /^https:\/\/huggingface\.co\/[^/]+\/[^/]+\/resolve\/[0-9a-f]{40}\//,
          );
          expect(source.sha256).toMatch(/^[0-9a-f]{64}$/);
        }
      }
    }
  });

  it("every voice has a voice file (Kokoro) or lives in the voice pack (Kitten)", () => {
    const kokoroFiles = new Set(
      kokoroEntry.artifacts.map((artifact) => artifact.id),
    );
    for (const voice of kokoroEntry.voices!)
      expect(kokoroFiles.has(`voice-${voice.id}`)).toBe(true);
    expect(
      kittenEntry.artifacts.some((artifact) => artifact.id === "voices"),
    ).toBe(true);
    expect(kittenEntry.voices!.length).toBeGreaterThanOrEqual(5);
    expect(kokoroEntry.voices!.map((voice) => voice.id)).toEqual(
      expect.arrayContaining(["af_heart", "am_michael"]),
    );
  });

  it("states the requirements honestly: 2 cores minimum, 4 recommended, over 1 GB RAM", () => {
    for (const { meta } of MODEL_ENTRIES) {
      expect(meta.requirements.cpuCores).toBe(2);
      expect(meta.requirements.recommendedCpuCores).toBe(4);
      expect(meta.requirements.ramMb).toBeGreaterThanOrEqual(1000);
    }
    expect(kokoroEntry.meta.cons.join(" ")).toMatch(/1\.2 GB of memory/);
  });

  it("Kokoro declares itself the recommended voice, above Kitten", () => {
    expect(kokoroEntry.meta.recommendedRank).toBeGreaterThan(
      kittenEntry.meta.recommendedRank ?? 0,
    );
  });

  it("is valid for the platform's entry contract", () => {
    for (const entry of MODEL_ENTRIES)
      expect(SpeechLibraryEntrySchema.safeParse(entry).success).toBe(true);
  });

  it("declares its default languages as tags and a tag on every voice", () => {
    expect(kokoroEntry.meta.languages).toEqual({
      kind: "tags",
      tags: ["en-US", "en-GB"],
    });
    expect(kittenEntry.meta.languages).toEqual({
      kind: "tags",
      tags: ["en-US"],
    });
    for (const entry of MODEL_ENTRIES)
      for (const voice of entry.voices!)
        expect({
          voice: voice.id,
          tagged: voice.language !== undefined,
        }).toEqual({ voice: voice.id, tagged: true });
  });

  it("Kokoro voices are tagged by their id: a* American, b* British, the rest by language", () => {
    const language = (prefix: string) =>
      KOKORO_VOICES.find((voice) => voice.id.startsWith(prefix))?.language;
    expect(language("a")).toBe("en-US");
    expect(language("b")).toBe("en-GB");
    expect(language("e")).toBe("es");
    expect(language("f")).toBe("fr-FR");
    expect(language("h")).toBe("hi");
    expect(language("i")).toBe("it");
    expect(language("p")).toBe("pt-BR");
    expect(
      KOKORO_VOICES.filter((voice) => voice.language === "en-GB").map(
        (voice) => voice.id,
      ),
    ).toEqual(["bf_emma", "bf_isabella", "bm_george", "bm_fable"]);
    for (const voice of KITTEN_VOICES) expect(voice.language).toBe("en-US");
  });

  it("routes a voice to its phonemizer by language: English to misaki (us or gb), others to eSpeak NG", () => {
    expect(kokoroPhonemizerOf({ voice: "af_heart" })).toEqual({
      engine: "misaki",
      variant: "us",
    });
    expect(kokoroPhonemizerOf({ voice: "bf_emma" })).toEqual({
      engine: "misaki",
      variant: "gb",
    });
    expect(kokoroPhonemizerOf({ voice: "bm_george" })).toEqual({
      engine: "misaki",
      variant: "gb",
    });
    expect(kokoroPhonemizerOf({ voice: "ff_siwis" })).toEqual({
      engine: "espeak",
      language: "fr-fr",
    });
    expect(kokoroPhonemizerOf({ voice: "pf_dora" })).toEqual({
      engine: "espeak",
      language: "pt-br",
    });
    expect(kokoroPhonemizerOf({ voice: "hf_alpha" })).toEqual({
      engine: "espeak",
      language: "hi",
    });
  });

  it("explains why the default install is English only", () => {
    expect(kokoroEntry.meta.cons.join(" ")).toMatch(/Multilingual/);
  });

  it("offers two variants: English (default, no GPL) and Multilingual, which needs eSpeak NG", () => {
    const [english, multilingual] = kokoroEntry.variants!;
    expect(english!.label).toBe("English (US and UK)");
    expect(english!.requiresEntries ?? []).toEqual([]);
    expect(multilingual!.label).toBe("Multilingual");
    expect(multilingual!.requiresEntries).toEqual(["espeak-ng"]);
    expect(multilingual!.notice).toBe(
      "eSpeak NG has its own license (GPL-3.0). You read and accept it before the installation.",
    );
    // The multilingual set contains every English voice and the other languages.
    const set = (variant: typeof english) =>
      new Set([variant!.artifactId, ...(variant!.alsoArtifactIds ?? [])]);
    for (const id of set(english)) expect(set(multilingual).has(id)).toBe(true);
    expect(set(multilingual).has("voice-ff_siwis")).toBe(true);
    expect(set(english).has("voice-ff_siwis")).toBe(false);
    // Every voice lives in a pinned file.
    for (const voice of kokoroEntry.voices!)
      expect(
        kokoroEntry.artifacts.some(
          (artifact) => artifact.id === voice.artifactId,
        ),
      ).toBe(true);
  });

  it("Kokoro (German): Apache-2.0 files pinned by checksum, German only, and it installs eSpeak NG as a separate entry", () => {
    expect(SpeechLibraryEntrySchema.safeParse(kokoroGermanEntry).success).toBe(
      true,
    );
    expect(kokoroGermanEntry.meta.languages).toEqual({
      kind: "tags",
      tags: ["de-DE"],
    });
    for (const artifact of kokoroGermanEntry.artifacts) {
      expect(artifact.license.spdx).toBe("Apache-2.0");
      for (const source of Object.values(artifact.sources)) {
        expect(source.url).toMatch(/\/resolve\/[0-9a-f]{40}\//);
        expect(source.sha256).toMatch(/^[0-9a-f]{64}$/);
      }
    }
    // The voice file is the one of the maker of the weights, not the converter's.
    const voice = kokoroGermanEntry.artifacts.find(
      (artifact) => artifact.id === "voice-df_anna",
    )!;
    expect(voice.sources["linux-x64"]!.url).toContain("/software-mansion/");
    expect(kokoroGermanEntry.variants![0]!.requiresEntries).toEqual([
      "espeak-ng",
    ]);
    // Anna talks too fast on the phone at the model's own speed.
    expect(kokoroGermanEntry.voices![0]).toMatchObject({
      id: "df_anna",
      defaultSpeed: 0.8,
    });
    // What is not known about the voice is said on the card.
    expect(kokoroGermanEntry.meta.cons.join(" ")).toMatch(
      /does not say whose recordings/,
    );
    // Kokoro stays the recommended voice of an English server.
    expect(kokoroGermanEntry.meta.recommendedRank!).toBeLessThan(
      kokoroEntry.meta.recommendedRank!,
    );
  });

  it("never lists the GPL program as an artifact of Kokoro: it is the eSpeak entry's, run as a separate process", () => {
    for (const artifact of kokoroEntry.artifacts)
      expect(artifact.license.spdx).toBe("Apache-2.0");
    for (const license of kokoroEntry.meta.licenses)
      expect(license.spdx).not.toMatch(/GPL/);
  });
});
