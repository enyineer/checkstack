import { describe, expect, it } from "bun:test";
import path from "node:path";
import { createEspeakPhonemizer } from "./espeak-phonemizer";
import { createPiperEngine } from "./piper-engine";
import { PIPER_VOICES } from "./piper-voices";

/**
 * The real Piper model over the real eSpeak NG program. Needs `espeak-ng` on
 * the PATH and the two files of the Thorsten voice in PIPER_VOICE_DIR, so it
 * only runs when that is set. Skipped everywhere else.
 */
const DIR = process.env.PIPER_VOICE_DIR;
const run = DIR ? describe : describe.skip;

run("Piper for real", () => {
  const voice = PIPER_VOICES[0]!;
  const file = (source: { path: string }) =>
    path.join(DIR!, source.path.split("/").at(-1)!);
  const engine = createPiperEngine({
    files: async () => ({
      "model-thorsten": file(voice.model),
      "config-thorsten": file(voice.config),
    }),
    missingReason: "not installed",
    phonemize: createEspeakPhonemizer({
      notation: "espeak",
      program: async () => ({ command: Bun.which("espeak-ng")!, env: {} }),
    }),
  });

  it("speaks a German alert faster than it is heard", async () => {
    const started = performance.now();
    const result = await engine.synthesize({
      text: "H T T P Prüfung fehlgeschlagen auf Jellyfin seit vierzehn Uhr.",
      locale: "de",
    });
    const took = performance.now() - started;
    console.log(
      `[piper] ${result.durationMs} ms of audio in ${Math.round(took)} ms (including the model load)`,
    );
    expect(result.durationMs).toBeGreaterThan(2000);
    expect(took).toBeLessThan(result.durationMs * 2);
    // 8 kHz 16-bit: 16 bytes per millisecond.
    expect(Math.round(result.audio.byteLength / 16)).toBe(result.durationMs);
  }, 60_000);
});
