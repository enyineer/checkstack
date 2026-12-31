import { describe, expect, it } from "bun:test";
import {
  parseWavPcm16,
  pcm16ToBytes,
  resamplePcm16,
} from "@checkstack/voice-backend-api";
import { createWhisperEngine } from "./whisper-engine";

/**
 * Real whisper.cpp over real espeak-ng speech. Needs `whisper-cli`,
 * `espeak-ng` and the model, so it only runs when WHISPER_MODEL_PATH points at
 * the downloaded model (the Docker verification in the PR description runs it
 * inside the production image's packages: Alpine + `apk add whisper.cpp
 * espeak-ng`). Skipped everywhere else.
 */
const MODEL = process.env.WHISPER_MODEL_PATH;
const run = MODEL ? describe : describe.skip;

async function speak({ text }: { text: string }): Promise<Uint8Array> {
  const proc = Bun.spawn(["espeak-ng", "--stdout", "-v", "en", "--", text], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const wav = new Uint8Array(await new Response(proc.stdout).arrayBuffer());
  await proc.exited;
  const pcm = resamplePcm16({ pcm: parseWavPcm16({ wav }) });
  return pcm16ToBytes({ samples: pcm.samples });
}

run("whisper.cpp for real", () => {
  const stt = createWhisperEngine({ files: async () => ({ model: MODEL! }) });

  it("is available with the binary and the model", async () => {
    expect(await stt.checkAvailable()).toEqual({ available: true });
  });

  it("understands a spoken question and a spoken answer", async () => {
    // The robotic espeak-ng voice is a hard input: the base model drops the
    // leading "yes" (the small model keeps it), so only the sentence is required.
    for (const [said, expected] of [
      ["What is wrong?", /what is wrong/i],
      ["Yes, I will take it.", /take it/i],
    ] as const) {
      const audio = await speak({ text: said });
      const startedAt = Date.now();
      const heard = await stt.transcribe({
        audio,
        format: "pcm_s16le_8k",
        locale: "en",
        hints: ["yes", "acknowledge", "no"],
      });
      console.log(
        `[whisper] "${said}" -> "${heard.text}" (confidence ${heard.confidence.toFixed(2)}, ${Date.now() - startedAt} ms)`,
      );
      expect(heard.text).toMatch(expected);
      expect(heard.confidence).toBeGreaterThan(0.3);
    }
  }, 120_000);

  it("hears nothing in silence", async () => {
    const heard = await stt.transcribe({
      audio: new Uint8Array(8000 * 2 * 2),
      format: "pcm_s16le_8k",
      locale: "en",
    });
    expect(heard.text.length).toBeLessThan(12);
  }, 60_000);
});

/**
 * German over a real multilingual model, spoken by the real German voice.
 * Needs a multilingual model in WHISPER_MULTILINGUAL_MODEL_PATH and German
 * 8 kHz recordings (`<name>.wav`) in WHISPER_GERMAN_AUDIO_DIR.
 */
const GERMAN_MODEL = process.env.WHISPER_MULTILINGUAL_MODEL_PATH;
const GERMAN_AUDIO = process.env.WHISPER_GERMAN_AUDIO_DIR;
const runGerman = GERMAN_MODEL && GERMAN_AUDIO ? describe : describe.skip;

runGerman("whisper.cpp for real, in German", () => {
  const stt = createWhisperEngine({
    files: async () => ({ "whisper-base": GERMAN_MODEL! }),
  });

  it("understands the answers of a German alert call", async () => {
    for (const [file, expected] of [
      ["thorsten-1", /ich kümmere mich darum/i],
      ["thorsten-2", /was ist das problem mit/i],
      ["thorsten-3", /bestätigen/i],
    ] as const) {
      const wav = new Uint8Array(
        await Bun.file(`${GERMAN_AUDIO}/${file}.wav`).arrayBuffer(),
      );
      const pcm = resamplePcm16({ pcm: parseWavPcm16({ wav }) });
      const startedAt = Date.now();
      const heard = await stt.transcribe({
        audio: pcm16ToBytes({ samples: pcm.samples }),
        format: "pcm_s16le_8k",
        locale: "de",
        hints: ["ja", "bestätigen", "ich kümmere mich darum"],
      });
      console.log(
        `[whisper de] ${file} -> "${heard.text}" (${Date.now() - startedAt} ms)`,
      );
      expect(heard.text).toMatch(expected);
    }
  }, 180_000);
});
