import { describe, expect, it } from "bun:test";
import { createPackPool } from "./pack-process";
import { fakeProgram } from "./test-support";
import {
  createTinyasrEngine,
  hintList,
  TINYASR_CONFIDENCE,
  TINYASR_MISSING_REASON,
  TINYASR_PACK_MISSING_REASON,
} from "./tinyasr-engine";

const files = {
  "silero-vad": "/v/vad.onnx",
  "fr-de": "/v/fr-de.tzf",
  "en-es-it-pt": "/v/en-es.tzf",
  "en-ru-uk": "/v/en-ru.tzf",
};

const words = (...texts: string[]) =>
  texts.map((text) => ({ text, start: 0, end: 1 }));

function setup({
  installed = files as Record<string, string> | null,
  program = fakeProgram({
    // A whole recording answers with words, a live one with events.
    answer: ({ session }) =>
      JSON.stringify(
        session.live ? [{ type: "commit", words: words("Ja.") }] : words("Ja."),
      ),
  }),
  located = true,
} = {}) {
  const pool = createPackPool({ command: () => "x", spawn: program.spawn });
  return {
    program,
    pool,
    engine: createTinyasrEngine({
      files: async () => installed ?? undefined,
      locate: () => (located ? "x" : undefined),
      pool,
    }),
  };
}

const audio = new Uint8Array(320);
const signal = () => new AbortController().signal;

describe("the engine", () => {
  it("says what is missing: the program, then a language pack", async () => {
    expect(await setup({ located: false }).engine.checkAvailable()).toEqual({
      available: false,
      reason: TINYASR_MISSING_REASON,
    });
    expect(await setup({ installed: null }).engine.checkAvailable()).toEqual({
      available: false,
      reason: TINYASR_PACK_MISSING_REASON,
    });
    expect(await setup().engine.checkAvailable()).toEqual({ available: true });
  });

  it("understands the languages of the installed packs, and any it offers while none is installed", async () => {
    const { engine } = setup();
    for (const locale of ["de", "de-AT", "fr", "en", "ru", "pt-BR"]) {
      expect(await engine.understands!({ locale })).toBe(true);
    }
    expect(await engine.understands!({ locale: "nl" })).toBe(false);
    const none = setup({ installed: null }).engine;
    expect(await none.understands!({ locale: "nl" })).toBe(true);
    expect(await none.understands!({ locale: "tlh" })).toBe(false);
  });

  it("uses the preferred pack of a language and the model's code", async () => {
    const { engine, program, pool } = setup();
    await engine.transcribe({
      audio,
      format: "pcm_s16le_8k",
      locale: "en-US",
    });
    expect(program.processes[0]!.modelPath).toBe("/v/en-ru.tzf");
    expect(program.processes[0]!.sessions.get(1)).toMatchObject({
      live: false,
      language: "en",
    });
    pool.stopAll();
  });

  it("sends 16 kHz audio and the phrases, and returns the words", async () => {
    const { engine, program, pool } = setup();
    const heard = await engine.transcribe({
      audio,
      format: "pcm_s16le_8k",
      locale: "de",
      hints: ["weiterleiten", "ich bin's!", "weiterleiten"],
    });
    expect(heard).toEqual({
      text: "Ja.",
      confidence: TINYASR_CONFIDENCE,
      language: "de",
    });
    const session = program.processes[0]!.sessions.get(1)!;
    expect(session.hints).toBe("weiterleiten, ich bin's");
    expect(session.audio).toHaveLength(audio.length * 2);
    pool.stopAll();
  });

  it("streams: partial text, the end of the turn, then the words", async () => {
    const program = fakeProgram({
      onAudio: ({ session, events }) => {
        if (session.audio.length > 600) return;
        events(
          JSON.stringify([
            { type: "partial", open: words("Ja."), tail: [] },
            { type: "eou", at: 0.5, p: 0.9 },
          ]),
        );
      },
      answer: () =>
        JSON.stringify([{ type: "commit", words: words("Ja.") }]),
    });
    const { engine, pool } = setup({ program });
    const partials: string[] = [];
    const turns: number[] = [];
    const stream = await engine.openStream({
      format: "pcm_s16le_8k",
      locale: "de",
      signal: signal(),
      onPartial: ({ text }) => partials.push(text),
      onEndOfTurn: ({ atMs }) => turns.push(atMs),
    });
    // Odd pieces: a sample may be split between two of them.
    stream.push({ audio: new Uint8Array(161) });
    stream.push({ audio: new Uint8Array(159) });
    expect((await stream.finish()).text).toBe("Ja.");
    expect(partials).toEqual(["Ja."]);
    expect(turns).toEqual([500]);
    expect(program.processes[0]!.sessions.get(1)?.audio).toHaveLength(640);
    pool.stopAll();
  });

  it("fails the stream when the program crashes, and works again afterwards", async () => {
    const { engine, program, pool } = setup();
    const request = {
      format: "pcm_s16le_8k" as const,
      locale: "de",
      signal: signal(),
    };
    const stream = await engine.openStream(request);
    stream.push({ audio });
    program.processes[0]!.crash();
    await expect(stream.finish()).rejects.toThrow("stopped");
    const again = await engine.openStream(request);
    again.push({ audio });
    expect((await again.finish()).text).toBe("Ja.");
    pool.stopAll();
  });

  it("limits the length of an answer", async () => {
    const { engine, pool } = setup();
    const stream = await engine.openStream({
      format: "pcm_s16le_8k",
      locale: "de",
      signal: signal(),
    });
    expect(() =>
      stream.push({ audio: new Uint8Array(91 * 16_000) }),
    ).toThrow("too long");
    stream.abort();
    pool.stopAll();
  });

  it("loads the pack before a call", async () => {
    const { engine, program, pool } = setup();
    await engine.prepare({ locale: "de" });
    await engine.prepare({ locale: "nl" });
    expect(program.processes.map((p) => p.modelPath)).toEqual([
      "/v/fr-de.tzf",
    ]);
    pool.stopAll();
  });

  it("keeps the hint list short", () => {
    expect(hintList({ hints: Array.from({ length: 200 }, (_, i) => `word number ${i}`) }).length).toBeLessThanOrEqual(600);
  });
});
