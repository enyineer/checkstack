import { describe, expect, it } from "bun:test";
import { SpeechLibraryEntrySchema } from "@checkstack/voice-backend-api";
import { kittenEntry, kokoroEntry } from "./entries";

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
        /misaki-js/,
      );
      expect(meta.licenses.map((license) => license.scope).join(" ")).toMatch(
        /onnxruntime-web/,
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
    expect(kokoroEntry.meta.cons.join(" ")).toMatch(/1\.2 GB RAM/);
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
});
