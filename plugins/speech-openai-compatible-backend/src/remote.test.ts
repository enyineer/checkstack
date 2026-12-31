import { describe, expect, it } from "bun:test";
import { fakeFetch, jsonResponse, wavResponse } from "./test-fetch";
import {
  synthesizeRemote,
  testRemoteServer,
  transcribeRemote,
  type RemoteSpeechConfig,
} from "./remote";

const CONFIG: RemoteSpeechConfig = {
  baseUrl: "http://gpu-box:8000/v1",
  model: "m1",
  voice: "af_heart",
  apiKey: "sk-secret",
};
const AUDIO = new Uint8Array(8000 * 2);

describe("synthesizeRemote", () => {
  it("posts the prepared text with model, voice and WAV format, and returns 8 kHz PCM", async () => {
    const fetchFn = fakeFetch({ answer: () => wavResponse() });
    const result = await synthesizeRemote({
      config: CONFIG,
      fetchFn,
      text: "Call at 2026-07-01",
    });
    const call = fetchFn.calls[0]!;
    expect(call.url).toBe("http://gpu-box:8000/v1/audio/speech");
    expect(call.method).toBe("POST");
    expect(call.headers.authorization).toBe("Bearer sk-secret");
    const body = JSON.parse(call.body as string) as Record<string, string>;
    expect(body).toMatchObject({
      model: "m1",
      voice: "af_heart",
      response_format: "wav",
    });
    expect(body.input).toBeString();
    expect(result.format).toBe("pcm_s16le_8k");
    expect(result.durationMs).toBe(1000);
    expect(result.audio.length).toBe(16_000);
  });

  it("prefers the requested voice and falls back to alloy and tts-1 for blank settings", async () => {
    const fetchFn = fakeFetch({ answer: () => wavResponse() });
    await synthesizeRemote({
      config: { ...CONFIG, model: "", voice: "" },
      fetchFn,
      text: "hi",
    });
    await synthesizeRemote({
      config: CONFIG,
      fetchFn,
      text: "hi",
      voice: "other",
    });
    expect(JSON.parse(fetchFn.calls[0]!.body as string)).toMatchObject({
      model: "tts-1",
      voice: "alloy",
    });
    expect(JSON.parse(fetchFn.calls[1]!.body as string)).toMatchObject({
      voice: "other",
    });
  });

  it("sends no authorization header without a key", async () => {
    const fetchFn = fakeFetch({ answer: () => wavResponse() });
    await synthesizeRemote({
      config: { ...CONFIG, apiKey: undefined },
      fetchFn,
      text: "hi",
    });
    expect(Object.keys(fetchFn.calls[0]!.headers)).not.toContain(
      "authorization",
    );
  });

  it("strips every trailing slash of the base URL", async () => {
    const fetchFn = fakeFetch({ answer: () => wavResponse() });
    await synthesizeRemote({
      config: { ...CONFIG, baseUrl: "https://api.openai.com/v1///" },
      fetchFn,
      text: "hi",
    });
    expect(fetchFn.calls[0]!.url).toBe(
      "https://api.openai.com/v1/audio/speech",
    );
  });

  it("throws with the status and a bounded, single-line body on an HTTP error", async () => {
    const fetchFn = fakeFetch({
      answer: () =>
        new Response(`bad\nmodel ${"x".repeat(400)}`, { status: 500 }),
    });
    const error = await synthesizeRemote({
      config: CONFIG,
      fetchFn,
      text: "hi",
    }).catch((caught: Error) => caught);
    expect((error as Error).message).toStartWith(
      "The server answered 500: bad model xxx",
    );
    expect((error as Error).message.length).toBeLessThan(200);
  });

  it("propagates a transport failure", async () => {
    const fetchFn = fakeFetch({
      answer: () => Promise.reject(new Error("ECONNREFUSED")),
    });
    await expect(
      synthesizeRemote({ config: CONFIG, fetchFn, text: "hi" }),
    ).rejects.toThrow("ECONNREFUSED");
  });
});

describe("transcribeRemote", () => {
  it("posts a 16 kHz WAV with model, language and hints as a form", async () => {
    const fetchFn = fakeFetch({
      answer: () => jsonResponse({ body: { text: " Yes,  I will. " } }),
    });
    const result = await transcribeRemote({
      config: CONFIG,
      fetchFn,
      audio: AUDIO,
      locale: "de-DE",
      hints: ["yes", "no"],
    });
    const call = fetchFn.calls[0]!;
    expect(call.url).toBe("http://gpu-box:8000/v1/audio/transcriptions");
    expect(call.headers.authorization).toBe("Bearer sk-secret");
    const form = call.body as FormData;
    expect(form.get("model")).toBe("m1");
    expect(form.get("language")).toBe("de");
    expect(form.get("prompt")).toBe("yes, no");
    expect(form.get("response_format")).toBe("json");
    const file = form.get("file") as File;
    expect(file.type).toBe("audio/wav");
    expect(new DataView(await file.arrayBuffer()).getUint32(24, true)).toBe(
      16_000,
    );
    expect(result).toEqual({
      text: "Yes, I will.",
      confidence: 0.9,
      language: "de",
    });
  });

  it("maps an empty transcript to zero confidence and omits language and prompt when unknown", async () => {
    const fetchFn = fakeFetch({
      answer: () => jsonResponse({ body: { text: "  " } }),
    });
    const result = await transcribeRemote({
      config: { ...CONFIG, model: "" },
      fetchFn,
      audio: AUDIO,
      locale: "x",
      hints: [],
    });
    const form = fetchFn.calls[0]!.body as FormData;
    expect(form.get("model")).toBe("whisper-1");
    expect(form.has("language")).toBe(false);
    expect(form.has("prompt")).toBe(false);
    expect(result).toEqual({ text: "", confidence: 0 });
  });

  it("bounds the prompt to 200 characters", async () => {
    const fetchFn = fakeFetch({
      answer: () => jsonResponse({ body: { text: "ok" } }),
    });
    await transcribeRemote({
      config: CONFIG,
      fetchFn,
      audio: AUDIO,
      locale: "en",
      hints: ["a".repeat(500)],
    });
    expect(
      ((fetchFn.calls[0]!.body as FormData).get("prompt") as string).length,
    ).toBe(200);
  });

  it("sends no authorization header without a key and strips trailing slashes", async () => {
    const fetchFn = fakeFetch({
      answer: () => jsonResponse({ body: { text: "ok" } }),
    });
    await transcribeRemote({
      config: { ...CONFIG, apiKey: undefined, baseUrl: "http://x/v1/" },
      fetchFn,
      audio: AUDIO,
      locale: "en",
    });
    expect(fetchFn.calls[0]!.url).toBe("http://x/v1/audio/transcriptions");
    expect(Object.keys(fetchFn.calls[0]!.headers)).not.toContain(
      "authorization",
    );
  });

  it("throws on an HTTP error and on an answer that is not a transcription", async () => {
    const failing = fakeFetch({
      answer: () => new Response("quota exceeded", { status: 429 }),
    });
    await expect(
      transcribeRemote({
        config: CONFIG,
        fetchFn: failing,
        audio: AUDIO,
        locale: "en",
      }),
    ).rejects.toThrow("The server answered 429: quota exceeded");
    const odd = fakeFetch({
      answer: () => jsonResponse({ body: { nope: true } }),
    });
    await expect(
      transcribeRemote({
        config: CONFIG,
        fetchFn: odd,
        audio: AUDIO,
        locale: "en",
      }),
    ).rejects.toThrow();
  });
});

describe("testRemoteServer", () => {
  const answerBoth = (heard: string) => (call: { url: string }) =>
    call.url.endsWith("/audio/speech")
      ? wavResponse()
      : jsonResponse({ body: { text: heard } });

  it("passes when the phrase is spoken and heard back, reporting timings and what was heard", async () => {
    const fetchFn = fakeFetch({
      answer: answerBoth("Press one to acknowledge."),
    });
    const outcome = await testRemoteServer({
      config: CONFIG,
      fetchFn,
      wantTts: true,
      wantStt: true,
    });
    expect(outcome.ok).toBe(true);
    expect(outcome.message).toBe(
      "The server answered: speech synthesis and transcription worked.",
    );
    expect(outcome.details).toMatch(/Speech synthesis worked \(\d+ ms\)\./);
    expect(outcome.details).toMatch(
      /Transcription worked \(\d+ ms\), heard "Press one to acknowledge\."/,
    );
    expect(fetchFn.calls.map((call) => call.url.split("/").pop())).toEqual([
      "speech",
      "transcriptions",
    ]);
  });

  it("fails when the phrase is not heard back", async () => {
    const outcome = await testRemoteServer({
      config: CONFIG,
      fetchFn: fakeFetch({ answer: answerBoth("banana") }),
      wantTts: true,
      wantStt: true,
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.message).toBe(
      "The server test failed: transcription did not work.",
    );
    expect(outcome.details).toContain(
      'Heard "banana" instead of the test phrase.',
    );
  });

  it("reports an HTTP 500 body of the synthesis, and still tries transcription with silence", async () => {
    const fetchFn = fakeFetch({
      answer: (call) =>
        call.url.endsWith("/audio/speech")
          ? new Response("model not loaded", { status: 500 })
          : jsonResponse({ body: { text: "" } }),
    });
    const outcome = await testRemoteServer({
      config: CONFIG,
      fetchFn,
      wantTts: true,
      wantStt: true,
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.message).toBe(
      "The server test failed: speech synthesis did not work.",
    );
    expect(outcome.details).toContain(
      "The server answered 500: model not loaded",
    );
    expect(outcome.details).toMatch(/Transcription worked/);
  });

  it("tests only the wanted direction", async () => {
    const fetchFn = fakeFetch({
      answer: () => jsonResponse({ body: { text: "" } }),
    });
    const outcome = await testRemoteServer({
      config: CONFIG,
      fetchFn,
      wantTts: false,
      wantStt: true,
    });
    expect(outcome.ok).toBe(true);
    expect(outcome.message).toBe("The server answered: transcription worked.");
    expect(fetchFn.calls).toHaveLength(1);
  });

  it("never puts the API key into the outcome", async () => {
    const fetchFn = fakeFetch({
      answer: () => new Response("Bearer sk-secret rejected", { status: 401 }),
    });
    const outcome = await testRemoteServer({
      config: { ...CONFIG, apiKey: "sk-other" },
      fetchFn,
      wantTts: true,
      wantStt: false,
    });
    expect(outcome.ok).toBe(false);
    expect(JSON.stringify(outcome)).not.toContain("sk-other");
  });

  it("reports a connection failure", async () => {
    const fetchFn = fakeFetch({
      answer: () => Promise.reject(new Error("getaddrinfo ENOTFOUND gpu-box")),
    });
    const outcome = await testRemoteServer({
      config: CONFIG,
      fetchFn,
      wantTts: true,
      wantStt: true,
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.details).toContain("ENOTFOUND");
  });
});
