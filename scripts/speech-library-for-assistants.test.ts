/**
 * Guard: an assistant sees EVERY entry of the speech library. A tool result
 * over the size limit is cut off after its first entries, and then the
 * assistant tells people that a voice does not exist.
 */
import { describe, expect, it } from "bun:test";
import { clampToolResult, MAX_TOOL_RESULT_CHARS } from "../core/ai-backend/src/chat/result-clamp.logic.ts";
import { projectSpeechLibraryForModel, projectSpeechPreviewForModel, SpeechLibrarySchema } from "../core/voice-common/src/speech-library.ts";
import { espeakEntry } from "../plugins/speech-espeak-backend/src/entries.ts";
import { fliteEntry } from "../plugins/speech-flite-backend/src/entries.ts";
import { kittenEntry, kokoroEntry, kokoroGermanEntry } from "../plugins/speech-neural-backend/src/entries.ts";
import { openAiEntry, selfHostedEntry } from "../plugins/speech-openai-compatible-backend/src/entries.ts";
import { whisperEntry } from "../plugins/speech-whisper-backend/src/entries.ts";
import { tinyasrEntry } from "../plugins/speech-tinyasr-backend/src/entries.ts";

const entries = [
  kokoroEntry, kokoroGermanEntry, kittenEntry, tinyasrEntry, whisperEntry, espeakEntry, fliteEntry, selfHostedEntry, openAiEntry,
];

const library = SpeechLibrarySchema.parse({
  entries: entries.map((entry) => ({
    meta: { ...entry.meta, name: entry.meta.label },
    installed: true,
    configured: true,
    installedAt: null,
    licenseAcknowledgedAt: null,
    licenseAcknowledgedBy: null,
    settings: null,
    pods: ["checkstack-0", "checkstack-1", "checkstack-2"].map((label) => ({
      label, thisServer: false, state: "ready", meetsRequirements: true, requirementIssues: [],
    })),
    downloadBytes: 1,
    variants: (entry.variants ?? []).map((variant) => ({
      id: variant.artifactId, label: variant.label, description: variant.description,
      sizeBytes: 1, selected: false, recommended: false,
      licenseNotice: "x".repeat(400),
    })),
    voices: (entry.voices ?? []).map((voice) => ({ ...voice, selected: false, speed: 0.85 })),
    speedRange: { min: 0.7, max: 1.3 },
    files: entry.artifacts.map((artifact) => ({
      artifactId: artifact.id, label: artifact.id, platforms: ["linux-x64"], url: "https://example.com/file",
      sha256: "a".repeat(64), size: 1, uploaded: false,
    })),
  })),
  storage: { state: "ready" },
  preferences: { tts: { default: null, byLocale: {} }, stt: { default: null, byLocale: {} } },
});

describe("the speech library for assistants", () => {
  it("fits into one tool result, with every entry", () => {
    const projected = projectSpeechLibraryForModel(library);
    expect(JSON.stringify(projected).length).toBeLessThan(MAX_TOOL_RESULT_CHARS);
    expect(clampToolResult({ result: projected }).clamped).toBe(false);
    for (const entry of entries) expect(JSON.stringify(projected)).toContain(`"id":"${entry.meta.id}"`);
  });

  it("returns an unexpected shape unchanged", () => {
    expect(projectSpeechLibraryForModel({ odd: true })).toEqual({ odd: true });
  });
});

describe("a speech preview for assistants", () => {
  it("says what was spoken and how long, never the audio", () => {
    expect(
      projectSpeechPreviewForModel({
        audioBase64: "A".repeat(50_000),
        mimeType: "audio/wav",
        durationMs: 2400,
        synthMs: 300,
        engineId: "speech-neural.kokoro-de",
        voiceId: "df_anna",
        text: "Hallo",
      }),
    ).toEqual({ format: "audio/wav", durationMs: 2400, text: "Hallo" });
  });

  it("returns an unexpected shape unchanged", () => {
    expect(projectSpeechPreviewForModel({ odd: true })).toEqual({ odd: true });
  });
});
