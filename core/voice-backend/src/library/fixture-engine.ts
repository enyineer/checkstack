import { pcm16ToBytes, type TtsEngine } from "@checkstack/voice-backend-api";

/**
 * TEST-ONLY engine behind the fixture library entries (never registered in
 * production): "speaks" a short tone whose pitch follows the chosen voice, so
 * the end-to-end tests can preview a voice without a real model. It is
 * `chunked`, so the platform's streaming and clip cache run for it too.
 */
export const FIXTURE_VOICE_PITCH: Record<string, number> = {
  low: 220,
  high: 440,
};

export function createFixtureTtsEngine({
  id,
  ready,
}: {
  id: string;
  /** Whether this server has finished installing the fixture entry. */
  ready: () => Promise<boolean>;
}): TtsEngine {
  return {
    id,
    // Ties the engine to its library entry: the preview ("speak with THIS
    // entry") and the chosen voice resolve the engine by this id.
    libraryEntryId: id,
    displayName: `Fixture ${id}`,
    priority: 50,
    chunked: true,
    async checkAvailable() {
      return (await ready())
        ? { available: true as const }
        : { available: false as const, reason: `${id} is not installed` };
    },
    async synthesize({ text, voice }) {
      const hz = FIXTURE_VOICE_PITCH[voice ?? "low"] ?? 220;
      const samples = new Int16Array(Math.min(8000, 800 + text.length * 160));
      for (let i = 0; i < samples.length; i++)
        samples[i] = Math.round(8000 * Math.sin((2 * Math.PI * hz * i) / 8000));
      return {
        audio: pcm16ToBytes({ samples }),
        format: "pcm_s16le_8k",
        durationMs: Math.round(samples.length / 8),
      };
    },
  };
}
