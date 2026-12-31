import {
  type EngineAvailability,
  type SpeechConnection,
  type SpeechToTextEngine,
  type TtsEngine,
} from "@checkstack/voice-backend-api";
import { synthesizeRemote, transcribeRemote, type RemoteFetch } from "./remote";

/** The saved connection of the entry, or undefined while none is saved. */
export type ConnectionSource = () => Promise<SpeechConnection | undefined>;

export const NOT_CONFIGURED =
  "No speech server is connected. An administrator connects one under Voices in the voice call settings.";
const SYNTHESIS_TIMEOUT_MS = 20_000;
const REMOTE_PRECEDENCE = 10;

export interface RemoteEngineOptions {
  /** The library entry the engine belongs to; the engine's local id is `<entryId>-tts` / `<entryId>-stt`. */
  entryId: string;
  /** The entry's name. */
  displayName: string;
  connection: ConnectionSource;
  fetchFn: RemoteFetch;
}

async function availability({
  connection,
}: {
  connection: ConnectionSource;
}): Promise<EngineAvailability> {
  return (await connection())
    ? { available: true }
    : { available: false, reason: NOT_CONFIGURED };
}

export function createRemoteTtsEngine({
  entryId,
  displayName,
  connection,
  fetchFn,
}: RemoteEngineOptions): TtsEngine {
  return {
    id: `${entryId}-tts`,
    label: displayName,
    libraryEntryId: entryId,
    precedence: REMOTE_PRECEDENCE,
    // `speed` of the OpenAI speech request. A model or server that ignores it
    // (OpenAI's gpt-4o-mini-tts) keeps its own speed.
    speedRange: { min: 0.7, max: 1.3 },
    checkAvailable: () => availability({ connection }),
    async soundVersion() {
      const config = await connection();
      return JSON.stringify([config?.baseUrl, config?.model, config?.voice]);
    },
    async synthesize({ text, voice, speed }) {
      const config = await connection();
      if (!config) throw new Error(NOT_CONFIGURED);
      return synthesizeRemote({
        config,
        fetchFn,
        text,
        voice,
        speed,
        signal: AbortSignal.timeout(SYNTHESIS_TIMEOUT_MS),
      });
    },
  };
}

export function createRemoteSttEngine({
  entryId,
  displayName,
  connection,
  fetchFn,
}: RemoteEngineOptions): SpeechToTextEngine {
  return {
    id: `${entryId}-stt`,
    label: displayName,
    libraryEntryId: entryId,
    precedence: REMOTE_PRECEDENCE,
    checkAvailable: () => availability({ connection }),
    async transcribe({ audio, format, locale, hints, signal }) {
      const config = await connection();
      if (!config) throw new Error(NOT_CONFIGURED);
      if (format !== "pcm_s16le_8k")
        throw new Error(`Unsupported audio format "${format}"`);
      return transcribeRemote({
        config,
        fetchFn,
        audio,
        locale,
        hints,
        signal,
      });
    },
  };
}
