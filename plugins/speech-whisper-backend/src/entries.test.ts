import { describe, expect, it } from "bun:test";
import { SpeechLibraryEntrySchema } from "@checkstack/voice-backend-api";
import { WHISPER_ENTRY_ID, whisperEntry } from "./entries";
import { SPEECH_MODELS } from "./speech-model";

describe("the whisper.cpp library entry", () => {
  it("keeps the persisted entry id", () => {
    expect(WHISPER_ENTRY_ID).toBe("whisper-cpp");
    expect(whisperEntry.meta.id).toBe("whisper-cpp");
    expect(whisperEntry.meta.kind).toBe("stt");
    expect(whisperEntry.meta.setup).toBe("install");
  });

  it("is valid for the platform's entry contract", () => {
    expect(SpeechLibraryEntrySchema.safeParse(whisperEntry).success).toBe(true);
  });

  it("is permissive only (MIT): no copyleft, so no license notice is needed", () => {
    for (const license of whisperEntry.meta.licenses)
      expect(license.spdx).toBe("MIT");
    for (const artifact of whisperEntry.artifacts)
      expect(artifact.license.spdx).toBe("MIT");
    expect(whisperEntry.meta.licenseNotice).toBeUndefined();
    expect(whisperEntry.meta.installOnRequest).toBe(true);
  });

  it("pins every model to a commit of the official repository, by 64-hex checksum and size", () => {
    expect(whisperEntry.artifacts.map((artifact) => artifact.id)).toEqual([
      "whisper-small.en",
      "whisper-base.en",
      "whisper-tiny.en",
      "whisper-base",
      "whisper-small-q5_1",
      "whisper-small",
    ]);
    for (const artifact of whisperEntry.artifacts) {
      expect(artifact.kind).toBe("file");
      expect(Object.keys(artifact.sources).toSorted()).toEqual([
        "linux-arm64",
        "linux-x64",
      ]);
      for (const source of Object.values(artifact.sources)) {
        expect(source.url).toMatch(
          /^https:\/\/huggingface\.co\/ggerganov\/whisper\.cpp\/resolve\/[0-9a-f]{40}\/ggml-/,
        );
        expect(source.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(source.size).toBeGreaterThan(0);
      }
    }
    expect(SPEECH_MODELS.length).toBe(6);
  });

  it("offers one variant per model, the most accurate first, and declares no recommendedRank", () => {
    expect(whisperEntry.variants?.map((variant) => variant.artifactId)).toEqual(
      whisperEntry.artifacts.map((artifact) => artifact.id),
    );
    expect(whisperEntry.variants?.[0]?.minCpuCores).toBe(4);
    expect(whisperEntry.meta.recommendedRank).toBeUndefined();
  });

  it("says per model what it understands: the default stays English only", () => {
    const tags = whisperEntry.variants!.map((variant) => ({
      id: variant.artifactId,
      german:
        variant.languages?.kind !== "depends" &&
        variant.languages?.tags.includes("de"),
    }));
    expect(tags.filter((tag) => tag.german).map((tag) => tag.id)).toEqual([
      "whisper-base",
      "whisper-small-q5_1",
      "whisper-small",
    ]);
    expect(whisperEntry.meta.languages).toEqual({
      kind: "tags",
      tags: ["en"],
    });
  });

  it("has no program layout and no connection (models only)", () => {
    expect(whisperEntry.layout).toBeUndefined();
    expect(whisperEntry.connection).toBeUndefined();
  });
});
