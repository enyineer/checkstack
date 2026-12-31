import {
  parseWavPcm16,
  pcm16ToBytes,
  prepareSpeechText,
  resamplePcm16,
  type SpeechConnection,
  type SpeechTranscript,
  type TtsResult,
} from "@checkstack/voice-backend-api";
import {
  extractErrorMessage,
  type ConnectionTestOutcome,
} from "@checkstack/common";
import { z } from "zod";
import { wavForWhisper } from "./wav";

export type RemoteSpeechConfig = SpeechConnection;
export type RemoteFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

const TranscriptionSchema = z.object({ text: z.string() });

function endpoint({
  baseUrl,
  path,
}: {
  baseUrl: string;
  path: string;
}): string {
  let base = baseUrl;
  while (base.endsWith("/")) base = base.slice(0, -1);
  return `${base}${path}`;
}

function headers({
  config,
}: {
  config: RemoteSpeechConfig;
}): Record<string, string> {
  return config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {};
}

async function describeFailure({
  response,
}: {
  response: Response;
}): Promise<string> {
  const raw = await response.text().catch(() => "");
  const body = raw.replaceAll(/\s+/g, " ").slice(0, 160);
  return `The server answered ${response.status}${body ? `: ${body}` : ""}`;
}

/** POST /audio/speech: the prompt as 8 kHz telephony PCM. A non-2xx answer or a transport failure throws. */
export async function synthesizeRemote({
  config,
  fetchFn,
  text,
  voice,
  speed,
  signal,
}: {
  config: RemoteSpeechConfig;
  fetchFn: RemoteFetch;
  text: string;
  voice?: string;
  speed?: number;
  signal?: AbortSignal;
}): Promise<TtsResult> {
  const input = prepareSpeechText({ text });
  const response = await fetchFn(
    endpoint({ baseUrl: config.baseUrl, path: "/audio/speech" }),
    {
      method: "POST",
      headers: { "content-type": "application/json", ...headers({ config }) },
      body: JSON.stringify({
        model: config.model || "tts-1",
        input,
        voice: voice || config.voice || "alloy",
        response_format: "wav",
        // Left out at the normal speed: some servers reject unknown parameters.
        ...(speed === undefined || speed === 1 ? {} : { speed }),
      }),
      signal,
    },
  );
  if (!response.ok) throw new Error(await describeFailure({ response }));
  const pcm = resamplePcm16({
    pcm: parseWavPcm16({ wav: new Uint8Array(await response.arrayBuffer()) }),
  });
  return {
    audio: pcm16ToBytes({ samples: pcm.samples }),
    format: "pcm_s16le_8k",
    durationMs: Math.round((pcm.samples.length / pcm.sampleRate) * 1000),
  };
}

/** The two-or-three letter language code of a locale (`en-US` is `en`), or undefined when it has none. */
function languageOf({ locale }: { locale: string }): string | undefined {
  const language = locale.toLowerCase().split(/[-_]/)[0];
  return language && /^[a-z]{2,3}$/.test(language) ? language : undefined;
}

/** POST /audio/transcriptions: what was heard in 8 kHz telephony PCM. A non-2xx answer or a transport failure throws. */
export async function transcribeRemote({
  config,
  fetchFn,
  audio,
  locale,
  hints,
  signal,
}: {
  config: RemoteSpeechConfig;
  fetchFn: RemoteFetch;
  audio: Uint8Array;
  locale: string;
  hints?: readonly string[];
  signal?: AbortSignal;
}): Promise<SpeechTranscript> {
  const form = new FormData();
  form.set(
    "file",
    new Blob([wavForWhisper({ pcm8k: audio }) as BlobPart], {
      type: "audio/wav",
    }),
    "answer.wav",
  );
  form.set("model", config.model || "whisper-1");
  form.set("response_format", "json");
  const language = languageOf({ locale });
  if (language) form.set("language", language);
  if (hints && hints.length > 0)
    form.set("prompt", hints.join(", ").slice(0, 200));
  const response = await fetchFn(
    endpoint({ baseUrl: config.baseUrl, path: "/audio/transcriptions" }),
    {
      method: "POST",
      headers: headers({ config }),
      body: form,
      signal,
    },
  );
  if (!response.ok) throw new Error(await describeFailure({ response }));
  const parsed = TranscriptionSchema.parse(await response.json());
  const text = parsed.text.replaceAll(/\s+/g, " ").trim();
  // The API reports no confidence; a non-empty transcript is trusted at a fixed level.
  return {
    text,
    confidence: text === "" ? 0 : 0.9,
    ...(language === undefined ? {} : { language }),
  };
}

interface DirectionResult {
  ok: boolean;
  ms: number;
  message?: string;
}

const TEST_PHRASE = "Press one to acknowledge";
const TEST_TIMEOUT_MS = 30_000;

/**
 * What the "Test" button does: synthesize a phrase, transcribe it back,
 * compare. The outcome states each direction in `details` (timing, what was
 * heard); no secret is ever part of it.
 */
export async function testRemoteServer({
  config,
  fetchFn,
  phrase = TEST_PHRASE,
  wantTts,
  wantStt,
}: {
  config: RemoteSpeechConfig;
  fetchFn: RemoteFetch;
  phrase?: string;
  wantTts: boolean;
  wantStt: boolean;
}): Promise<ConnectionTestOutcome> {
  let audio: Uint8Array | undefined;
  let tts: DirectionResult | undefined;
  let stt: DirectionResult | undefined;
  let heard: string | undefined;
  if (wantTts) {
    const started = Date.now();
    try {
      const spoken = await synthesizeRemote({
        config,
        fetchFn,
        text: phrase,
        signal: AbortSignal.timeout(TEST_TIMEOUT_MS),
      });
      audio = spoken.audio;
      tts = { ok: true, ms: Date.now() - started };
    } catch (error) {
      tts = {
        ok: false,
        ms: Date.now() - started,
        message: extractErrorMessage(error),
      };
    }
  }
  if (wantStt) {
    const started = Date.now();
    try {
      // Without speech of its own, a silent clip still proves the endpoint answers.
      const input = audio ?? new Uint8Array(8000 * 2);
      const result = await transcribeRemote({
        config,
        fetchFn,
        audio: input,
        locale: "en",
        signal: AbortSignal.timeout(TEST_TIMEOUT_MS),
      });
      heard = result.text;
      const matches =
        audio === undefined || /press one|acknowledge/i.test(result.text);
      stt = matches
        ? { ok: true, ms: Date.now() - started }
        : {
            ok: false,
            ms: Date.now() - started,
            message: `Heard "${result.text}" instead of the test phrase.`,
          };
    } catch (error) {
      stt = {
        ok: false,
        ms: Date.now() - started,
        message: extractErrorMessage(error),
      };
    }
  }
  const directions: Array<{ name: string; result: DirectionResult }> = [
    ...(tts ? [{ name: "Speech synthesis", result: tts }] : []),
    ...(stt ? [{ name: "Transcription", result: stt }] : []),
  ];
  const lines = directions.map(({ name, result }) =>
    result.ok
      ? `${name} worked (${result.ms} ms)${name === "Transcription" && heard ? `, heard "${heard}"` : ""}.`
      : `${name} failed (${result.ms} ms): ${result.message}`,
  );
  const failed = directions.filter(({ result }) => !result.ok);
  const message =
    failed.length === 0
      ? `The server answered: ${directions.map(({ name }) => name.toLowerCase()).join(" and ")} worked.`
      : `The server test failed: ${failed.map(({ name }) => name.toLowerCase()).join(" and ")} did not work.`;
  return { ok: failed.length === 0, message, details: lines.join("\n") };
}
