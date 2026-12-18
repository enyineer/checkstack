import { describe, expect, it } from "bun:test";
import {
  createRemoteSttEngine,
  createRemoteTtsEngine,
  NOT_CONFIGURED,
} from "./engines";
import { fakeFetch, jsonResponse, wavResponse } from "./test-fetch";

const CONFIG = {
  baseUrl: "http://gpu-box:8000/v1/",
  model: "m1",
  voice: "v1",
  apiKey: undefined,
};
const AUDIO = new Uint8Array(8000 * 2);

describe("the remote engines", () => {
  it("map the old ids mechanically and belong to their library entry", () => {
    const fetchFn = fakeFetch({ answer: () => wavResponse() });
    const base = {
      displayName: "OpenAI audio API",
      connection: async () => CONFIG,
      fetchFn,
    };
    const tts = createRemoteTtsEngine({ ...base, entryId: "openai-audio" });
    const stt = createRemoteSttEngine({ ...base, entryId: "openai-audio" });
    expect([tts.id, stt.id]).toEqual(["openai-audio-tts", "openai-audio-stt"]);
    expect([tts.libraryEntryId, stt.libraryEntryId]).toEqual([
      "openai-audio",
      "openai-audio",
    ]);
    expect([tts.displayName, stt.displayName]).toEqual([
      "OpenAI audio API",
      "OpenAI audio API",
    ]);
    expect([tts.priority, stt.priority]).toEqual([10, 10]);
  });

  it("are unavailable, with the reason, until a connection is saved, and refuse to run", async () => {
    const fetchFn = fakeFetch({ answer: () => wavResponse() });
    const base = {
      entryId: "openai-compatible-server",
      displayName: "Self-hosted",
      connection: async () => undefined,
      fetchFn,
    };
    const tts = createRemoteTtsEngine(base);
    const stt = createRemoteSttEngine(base);
    expect(await tts.checkAvailable()).toEqual({
      available: false,
      reason: NOT_CONFIGURED,
    });
    expect(await stt.checkAvailable()).toEqual({
      available: false,
      reason: NOT_CONFIGURED,
    });
    await expect(tts.synthesize({ text: "hi", locale: "en" })).rejects.toThrow(
      NOT_CONFIGURED,
    );
    await expect(
      stt.transcribe({ audio: AUDIO, format: "pcm_s16le_8k", locale: "en" }),
    ).rejects.toThrow(NOT_CONFIGURED);
    expect(fetchFn.calls).toHaveLength(0);
  });

  it("read the saved connection on every call (a change applies at once)", async () => {
    let current: typeof CONFIG | undefined;
    const fetchFn = fakeFetch({ answer: () => wavResponse() });
    const tts = createRemoteTtsEngine({
      entryId: "openai-compatible-server",
      displayName: "Self-hosted",
      connection: async () => current,
      fetchFn,
    });
    expect((await tts.checkAvailable()).available).toBe(false);
    current = CONFIG;
    expect(await tts.checkAvailable()).toEqual({ available: true });
    await tts.synthesize({ text: "hi", locale: "en", voice: "v2" });
    expect(fetchFn.calls[0]!.url).toBe("http://gpu-box:8000/v1/audio/speech");
    expect(JSON.parse(fetchFn.calls[0]!.body as string)).toMatchObject({
      voice: "v2",
    });
  });

  it("transcribe to a SpeechTranscript with the requested language", async () => {
    const fetchFn = fakeFetch({
      answer: () => jsonResponse({ body: { text: "acknowledge" } }),
    });
    const stt = createRemoteSttEngine({
      entryId: "openai-audio",
      displayName: "OpenAI audio API",
      connection: async () => CONFIG,
      fetchFn,
    });
    expect(
      await stt.transcribe({
        audio: AUDIO,
        format: "pcm_s16le_8k",
        locale: "en-US",
        hints: ["acknowledge"],
      }),
    ).toEqual({
      text: "acknowledge",
      confidence: 0.9,
      language: "en",
    });
  });

  it("refuse an audio format they cannot send, and surface server failures as errors", async () => {
    const failing = fakeFetch({
      answer: () => new Response("boom", { status: 502 }),
    });
    const stt = createRemoteSttEngine({
      entryId: "openai-audio",
      displayName: "x",
      connection: async () => CONFIG,
      fetchFn: failing,
    });
    await expect(
      stt.transcribe({ audio: AUDIO, format: "g711_ulaw_8k", locale: "en" }),
    ).rejects.toThrow("Unsupported");
    await expect(
      stt.transcribe({ audio: AUDIO, format: "pcm_s16le_8k", locale: "en" }),
    ).rejects.toThrow("The server answered 502: boom");
    const tts = createRemoteTtsEngine({
      entryId: "openai-audio",
      displayName: "x",
      connection: async () => CONFIG,
      fetchFn: failing,
    });
    await expect(tts.synthesize({ text: "hi", locale: "en" })).rejects.toThrow(
      "502",
    );
  });
});
