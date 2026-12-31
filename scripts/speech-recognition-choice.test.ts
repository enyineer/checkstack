import { describe, expect, it } from "bun:test";
import { createSpeechService } from "../core/voice-backend/src/speech-service";
import { createTinyasrEngine } from "../plugins/speech-tinyasr-backend/src/tinyasr-engine";
import { createWhisperEngine } from "../plugins/speech-whisper-backend/src/whisper-engine";

/**
 * Which speech recognition a call uses, with the two real engines: the upgrade
 * of an installation that has Whisper, then language packs added one by one.
 */
const WHISPER = "speech-whisper.whisper.cpp";
const TINYASR = "speech-tinyasr.tinyasr";

function server({
  whisperModel,
  packs = [],
  chosen = {},
  tinyasrProgram = true,
}: {
  whisperModel?: "whisper-base" | "whisper-base.en";
  packs?: string[];
  /** The administrator's choice per language: a library entry id. */
  chosen?: Record<string, string>;
  tinyasrProgram?: boolean;
}) {
  const whisper = createWhisperEngine({
    runtime: {
      locate: () => "/bin/whisper-cli",
      run: async () => ({ stdout: "", stderr: "", exitCode: 0 }),
    },
    files: async () =>
      whisperModel ? { [whisperModel]: "/m.bin" } : undefined,
  });
  const tinyasr = createTinyasrEngine({
    locate: () => (tinyasrProgram ? "/bin/checkstack-tinyasr" : undefined),
    files: async () =>
      packs.length === 0
        ? undefined
        : Object.fromEntries(
            ["silero-vad", ...packs].map((id) => [id, `/v/${id}`]),
          ),
  });
  return createSpeechService({
    engines: () => [whisper, tinyasr],
    preferred: async ({ locale }) => chosen[locale],
  });
}

const engineFor = async (
  speech: ReturnType<typeof server>,
  locale: string,
) => {
  const status = await speech.status({ locale });
  return status.available ? status.engineId : undefined;
};

describe("which speech recognition a call uses", () => {
  it("keeps Whisper after the upgrade until a language pack is installed", async () => {
    const speech = server({ whisperModel: "whisper-base" });
    expect(await engineFor(speech, "en")).toBe(WHISPER);
    expect(await engineFor(speech, "de")).toBe(WHISPER);
  });

  it("then uses TinyASR for the languages of the pack and Whisper for the rest", async () => {
    const speech = server({
      whisperModel: "whisper-base",
      packs: ["fr-de"],
    });
    expect(await engineFor(speech, "de")).toBe(TINYASR);
    expect(await engineFor(speech, "en")).toBe(WHISPER);
  });

  it("respects an engine the administrator chose for a language", async () => {
    const speech = server({
      whisperModel: "whisper-base",
      packs: ["fr-de", "en-ru-uk"],
      chosen: { de: "whisper-cpp" },
    });
    expect(await engineFor(speech, "de")).toBe(WHISPER);
    expect(await engineFor(speech, "en")).toBe(TINYASR);
  });

  it("stays on Whisper where the TinyASR program is missing", async () => {
    const speech = server({
      whisperModel: "whisper-base",
      packs: ["fr-de"],
      tinyasrProgram: false,
    });
    expect(await engineFor(speech, "de")).toBe(WHISPER);
  });

  it("uses a pack alone for a language no other engine has", async () => {
    const speech = server({
      whisperModel: "whisper-base.en",
      packs: ["nl-sv-no-da-is-af"],
    });
    expect(await engineFor(speech, "nl")).toBe(TINYASR);
    expect(await engineFor(speech, "en")).toBe(WHISPER);
    expect(await engineFor(speech, "de")).toBeUndefined();
    expect(await speech.available()).toBe(true);
  });

  it("says to install a language pack on a new installation", async () => {
    const status = await server({}).status({ locale: "de" });
    expect(status).toMatchObject({
      available: false,
      engineId: TINYASR,
      reason: expect.stringContaining("language pack"),
    });
  });
});
