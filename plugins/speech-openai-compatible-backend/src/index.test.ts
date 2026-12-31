import { describe, expect, it } from "bun:test";
import {
  speechLibraryExtensionPoint,
  speechToTextEngineExtensionPoint,
  ttsEngineExtensionPoint,
  type SpeechConnection,
  type SpeechLibraryRegisterArgs,
  type SpeechToTextEngine,
  type TtsEngine,
} from "@checkstack/voice-backend-api";
import plugin, { openAiEntry, selfHostedEntry } from "./index";
import { fakeFetch, jsonResponse, wavResponse } from "./test-fetch";

interface Init {
  deps: Record<string, unknown>;
  init: (deps: { network: unknown }) => Promise<void>;
}

describe("the OpenAI-compatible plugin registration", () => {
  it("registers both entries with a connection test, and a TTS and an STT engine per entry on the saved connection", async () => {
    const connections = new Map<string, SpeechConnection | undefined>([
      [
        "openai-compatible-server",
        {
          baseUrl: "http://gpu:8000/v1",
          model: "m",
          voice: "v",
          apiKey: undefined,
        },
      ],
    ]);
    const registered: SpeechLibraryRegisterArgs[] = [];
    const tts: TtsEngine[] = [];
    const stt: SpeechToTextEngine[] = [];
    const fetchFn = fakeFetch({
      answer: (call) =>
        call.url.endsWith("/audio/speech")
          ? wavResponse()
          : jsonResponse({ body: { text: "Press one to acknowledge" } }),
    });
    const externalFetchOptions: unknown[] = [];
    let captured: Init | undefined;
    const env = {
      getExtensionPoint: (ref: unknown) => {
        if (ref === speechLibraryExtensionPoint) {
          return {
            register: (args: SpeechLibraryRegisterArgs) => {
              registered.push(args);
              return {
                localFiles: async () => undefined,
                localProgram: async () => undefined,
                connection: async () => connections.get(args.entry.meta.id),
              };
            },
          };
        }
        if (ref === ttsEngineExtensionPoint)
          return { register: (engine: TtsEngine) => tts.push(engine) };
        if (ref === speechToTextEngineExtensionPoint)
          return { register: (engine: SpeechToTextEngine) => stt.push(engine) };
        throw new Error("unexpected extension point");
      },
      registerInit: (init: Init) => {
        captured = init;
      },
    };
    (plugin as unknown as { register: (env: unknown) => void }).register(env);
    expect(Object.keys(captured!.deps)).toEqual(["network"]);
    await captured!.init({
      network: {
        externalFetch: (options: unknown) => {
          externalFetchOptions.push(options);
          return fetchFn;
        },
      },
    });

    expect(externalFetchOptions).toEqual([
      { userAgent: "Checkstack-voice", timeoutMs: 30_000 },
    ]);
    expect(registered.map((args) => args.entry)).toEqual([
      selfHostedEntry,
      openAiEntry,
    ]);
    expect(tts.map((engine) => engine.id)).toEqual([
      "openai-compatible-server-tts",
      "openai-audio-tts",
    ]);
    expect(stt.map((engine) => engine.id)).toEqual([
      "openai-compatible-server-stt",
      "openai-audio-stt",
    ]);
    expect(tts.map((engine) => engine.libraryEntryId)).toEqual([
      "openai-compatible-server",
      "openai-audio",
    ]);

    // Availability follows the saved connection of each entry.
    expect(await tts[0]!.checkAvailable()).toEqual({ available: true });
    expect((await tts[1]!.checkAvailable()).available).toBe(false);
    expect((await stt[1]!.checkAvailable()).available).toBe(false);

    // The "Test" button of the entry runs both directions through the outbound fetch.
    const outcome = await registered[0]!.testConnection!({
      connection: connections.get("openai-compatible-server")!,
    });
    expect(outcome.ok).toBe(true);
    expect(fetchFn.calls.map((call) => call.url)).toEqual([
      "http://gpu:8000/v1/audio/speech",
      "http://gpu:8000/v1/audio/transcriptions",
    ]);
  });
});
