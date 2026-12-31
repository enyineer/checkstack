import { describe, expect, it } from "bun:test";
import type { CompiledCallFlow } from "@checkstack/voice-common";
import { createBuiltInFlowNodeTypeRegistry } from "./flow-nodes";
import {
  compileCallFlow,
  createCallSpeech,
  createPreparationQueue,
  openingText,
  type TtsResult,
  type TtsSynthesizer,
} from "@checkstack/voice-backend-api";
import { assertSpeaksAfterPickup } from "@checkstack/voice-backend-api/testing";

const nodes = createBuiltInFlowNodeTypeRegistry();
const OPENING = openingText({ locale: "en" })!;
const PROMPT = "Alert on db-1. Press 1 to acknowledge.";

const flow: CompiledCallFlow = await compileCallFlow({
  nodes,
  locale: "en",
  variables: { "system.name": "db-1" },
  flow: {
    id: "f",
    graph: {
      entryNodeId: "hello",
      nodes: [
        { id: "hello", type: "voice.say", source: "fixed", text: { en: "Hello." } },
        {
          id: "ask",
          type: "voice.keypress",
          prompt: { en: "Alert on {{system.name}}. Press 1 to acknowledge." },
          keys: ["1"],
          timeoutSeconds: 5,
          maxRetries: 0,
        },
        { id: "ack", type: "voice.action", action: "acknowledge", confirm: { en: "Thanks." } },
      ],
      edges: [
        { from: { nodeId: "hello", port: "next" }, to: "ask" },
        { from: { nodeId: "ask", port: "1" }, to: "ack" },
      ],
    },
  },
});

/** A synthesizer whose audio says which text it is, after a delay per text. */
function fake({ delayMs = () => 0, failOnce }: {
  delayMs?: (text: string) => number;
  failOnce?: string;
} = {}) {
  const asked: string[] = [];
  let failed = false;
  const result = (text: string): TtsResult => ({
    audio: new TextEncoder().encode(text),
    format: "pcm_s16le_8k",
    durationMs: 1,
  });
  const tts: TtsSynthesizer = {
    synthesize: async ({ text }) => result(text),
    async *synthesizeStream({ text }) {
      asked.push(text);
      await Bun.sleep(delayMs(text));
      if (text === failOnce && !failed) {
        failed = true;
        throw new Error("engine crashed");
      }
      yield result(text);
    },
  };
  return { tts, asked };
}

async function heard(speech: TtsSynthesizer, text: string) {
  const out: string[] = [];
  for await (const piece of speech.synthesizeStream({ text, locale: "en" })) {
    out.push(
      piece.audio.length === 8000 ? "<tone>" : new TextDecoder().decode(piece.audio),
    );
  }
  return out;
}

const speechOf = (
  tts: TtsSynthesizer,
  extra: Partial<Parameters<typeof createCallSpeech>[0]> = {},
) =>
  createCallSpeech({
    tts,
    flow,
    nodes,
    locale: "en",
    graceMs: 30,
    queue: createPreparationQueue({ limit: 2 }),
    ...extra,
  });

describe("createCallSpeech", () => {
  it("produces the opening speech as soon as it is created, and returns at once", async () => {
    const engine = fake({ delayMs: () => 50 });
    const started = performance.now();
    speechOf(engine.tts);
    expect(performance.now() - started).toBeLessThan(25);
    await Bun.sleep(150);
    expect(engine.asked).toEqual([OPENING, "Hello.", PROMPT, "Thanks."]);
  });

  it("plays no opening line when the first sentence is ready at pickup", async () => {
    const speech = speechOf(fake().tts);
    await Bun.sleep(10);
    expect(await heard(speech, "Hello.")).toEqual(["Hello."]);
  });

  it("plays the fixed opening line when the first sentence is not ready, then the sentence", async () => {
    const engine = fake({ delayMs: (text) => (text === OPENING ? 0 : 200) });
    const speech = speechOf(engine.tts);
    await Bun.sleep(10);
    expect(await heard(speech, "Hello.")).toEqual([OPENING, "Hello."]);
    // Only the first sentence of the call gets an opening.
    expect(await heard(speech, "Thanks.")).toEqual(["Thanks."]);
    expect(engine.asked.filter((text) => text === "Hello.")).toHaveLength(1);
  });

  it("plays a tone when even the opening line is not ready", async () => {
    const speech = speechOf(fake({ delayMs: () => 100 }).tts);
    expect(await heard(speech, "Hello.")).toEqual(["<tone>", "Hello."]);
  });

  it("is prepared once everything the flow can say is there, the opening speech first", async () => {
    const engine = fake({ delayMs: () => 20 });
    const speech = speechOf(engine.tts, {
      queue: createPreparationQueue({ limit: 1 }),
    });
    expect(await speech.prepared()).toBe(true);
    expect(engine.asked).toEqual([OPENING, "Hello.", PROMPT, "Thanks."]);
    const answered = performance.now();
    for (const text of ["Hello.", PROMPT, "Thanks."]) {
      expect(await heard(speech, text)).toEqual([text]);
    }
    expect(performance.now() - answered).toBeLessThan(15);
    // Nothing was produced twice.
    expect(engine.asked).toHaveLength(4);
  });

  it("does not hold an alert back for a voice that hangs", async () => {
    const speech = speechOf(fake({ delayMs: () => 5000 }).tts);
    const started = performance.now();
    expect(await speech.prepared({ maxMs: 50 })).toBe(false);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("is prepared when a sentence cannot be produced: it is tried again when spoken", async () => {
    const engine = fake({ failOnce: "Hello." });
    const speech = speechOf(engine.tts);
    expect(await speech.prepared()).toBe(true);
    expect(await heard(speech, "Hello.")).toEqual(["Hello."]);
  });

  it("waits for a text the assistant is still writing", async () => {
    const written = Promise.withResolvers<string>();
    const speech = speechOf(fake().tts, {
      rewrites: new Map([["Hello.", written.promise]]),
    });
    expect(await speech.prepared({ maxMs: 30 })).toBe(false);
    written.resolve("Good evening.");
    expect(await speech.prepared()).toBe(true);
    expect(await heard(speech, "Hello.")).toEqual(["Good evening."]);
  });

  it("produces nothing further once the call is over", async () => {
    const engine = fake({ delayMs: () => 40 });
    const over = new AbortController();
    const speech = speechOf(engine.tts, {
      signal: over.signal,
      queue: createPreparationQueue({ limit: 1 }),
    });
    await Bun.sleep(10);
    over.abort();
    await Bun.sleep(120);
    // The opening and the sentence already being produced; the prompt never.
    expect(engine.asked).toEqual([OPENING, "Hello."]);
    expect(await heard(speech, "Hello.")).toEqual([]);
  });

  it("speaks the assistant's text instead of its fallback, with the opening while it is written", async () => {
    const written = Promise.withResolvers<string>();
    const engine = fake();
    const speech = speechOf(engine.tts, {
      rewrites: new Map([["Hello.", written.promise]]),
    });
    await Bun.sleep(10);
    setTimeout(() => written.resolve("Database one is down."), 100);
    expect(await heard(speech, "Hello.")).toEqual([
      OPENING,
      "Database one is down.",
    ]);
    expect(engine.asked).not.toContain("Hello.");
  });

  it("tries once more when producing a sentence ahead failed", async () => {
    const engine = fake({ failOnce: "Hello." });
    const speech = speechOf(engine.tts);
    await Bun.sleep(10);
    expect(await heard(speech, "Hello.")).toEqual(["Hello."]);
  });
});

describe("the short phrases of a call", () => {
  const FILLER = "One moment, let me check.";

  it("are produced before the call is dialed, and handed out once complete", async () => {
    const engine = fake();
    const speech = speechOf(engine.tts, { fillers: [FILLER] });
    expect(await speech.prepared()).toBe(true);
    const ready = speech.ready({ text: FILLER });
    expect(new TextDecoder().decode(ready?.audio)).toBe(FILLER);
  });

  it("are not handed out while they are still being produced", async () => {
    const engine = fake({ delayMs: (text) => (text === FILLER ? 200 : 0) });
    const speech = speechOf(engine.tts, { fillers: [FILLER] });
    expect(await speech.prepared({ maxMs: 40 })).toBe(false);
    expect(speech.ready({ text: FILLER })).toBeUndefined();
  });

  it("are not handed out when the voice failed on them", async () => {
    const engine = fake({ failOnce: FILLER });
    const speech = speechOf(engine.tts, { fillers: [FILLER] });
    await speech.prepared();
    expect(speech.ready({ text: FILLER })).toBeUndefined();
  });

  it("are produced before the texts that can follow a question", async () => {
    const engine = fake({ delayMs: () => 5 });
    const speech = speechOf(engine.tts, {
      fillers: [FILLER],
      queue: createPreparationQueue({ limit: 1 }),
    });
    await speech.prepared();
    expect(engine.asked.indexOf(FILLER)).toBeLessThan(
      engine.asked.indexOf("Thanks."),
    );
  });
});

/**
 * A voice on one CPU: every piece costs work, and pieces computed at the same
 * time share it, so both take longer.
 */
function oneCpu({ pieceMs, pieces }: { pieceMs: number; pieces: number }) {
  const jobs = new Set<{ left: number; done: () => void }>();
  const log: string[] = [];
  let last = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    const share = (now - last) / Math.max(jobs.size, 1);
    last = now;
    for (const job of jobs) {
      job.left -= share;
      if (job.left <= 0) {
        jobs.delete(job);
        job.done();
      }
    }
  }, 2);
  const work = (ms: number) =>
    new Promise<void>((done) => {
      if (jobs.size === 0) last = performance.now();
      jobs.add({ left: ms, done });
    });
  const result: TtsResult = {
    audio: new Uint8Array(2),
    format: "pcm_s16le_8k",
    durationMs: 1,
  };
  const tts: TtsSynthesizer = {
    synthesize: async () => result,
    async *synthesizeStream({ text }) {
      // The opening line is a ready clip and costs nothing.
      if (text === OPENING) {
        yield result;
        return;
      }
      for (let index = 0; index < pieces; index++) {
        log.push(`start ${text} ${index}`);
        await work(pieceMs);
        log.push(`end ${text} ${index}`);
        yield result;
      }
    },
  };
  return { tts, log, stop: () => clearInterval(timer) };
}

async function timed(speech: TtsSynthesizer, text: string) {
  const started = performance.now();
  await heard(speech, text);
  return performance.now() - started;
}

describe("priority of the sentence a caller waits for", () => {
  /** Three pieces of 60 ms: 180 ms when the sentence has the CPU alone. */
  const engine = () => oneCpu({ pieceMs: 60, pieces: 3 });
  const ALONE_MS = 180;

  it("is not slowed down by what can follow the question, which starts afterwards", async () => {
    const cpu = engine();
    const speech = speechOf(cpu.tts, {
      queue: createPreparationQueue({ limit: 1 }),
      graceMs: 5000,
    });
    const took = await timed(speech, PROMPT);
    expect(took).toBeLessThan(ALONE_MS * 1.3);
    // The other sentences of the opening, then what follows the question.
    await Bun.sleep(500);
    expect(cpu.log.indexOf("start Thanks. 0")).toBeGreaterThan(
      cpu.log.indexOf(`end ${PROMPT} 2`),
    );
    cpu.stop();
  });

  it("makes the preparations of other calls on the pod wait", async () => {
    const cpu = engine();
    const queue = createPreparationQueue({ limit: 1 });
    const caller = speechOf(cpu.tts, { queue, graceMs: 5000 });
    const live = timed(caller, "Somebody is waiting for this.");
    // Another call is created while that sentence is produced.
    speechOf(cpu.tts, { queue });
    expect(await live).toBeLessThan(ALONE_MS * 1.3);
    const end = cpu.log.indexOf("end Somebody is waiting for this. 2");
    await Bun.sleep(30);
    // Started only once the sentence somebody waited for was done.
    expect(end).toBeGreaterThan(-1);
    expect(cpu.log.indexOf("start Hello. 0")).toBeGreaterThan(end);
    cpu.stop();
  });

  it("pauses a running preparation before its next piece", async () => {
    const cpu = oneCpu({ pieceMs: 60, pieces: 6 });
    const queue = createPreparationQueue({ limit: 1 });
    speechOf(cpu.tts, { queue });
    await Bun.sleep(20);
    const caller = speechOf(cpu.tts, { queue, graceMs: 5000 });
    const took = await timed(caller, "Somebody is waiting for this.");
    // 360 ms alone, plus at most the one piece that was in flight.
    expect(took).toBeLessThan(360 + 60 * 1.6);
    cpu.stop();
  });

  it("starts the first words of a new call before the later ones of an earlier call", async () => {
    const cpu = oneCpu({ pieceMs: 20, pieces: 1 });
    const queue = createPreparationQueue({ limit: 1 });
    const release = queue.hold();
    speechOf(cpu.tts, { queue });
    speechOf(cpu.tts, {
      queue,
      rewrites: new Map([["Hello.", Promise.resolve("Second call.")]]),
    });
    await Bun.sleep(10);
    release();
    await Bun.sleep(150);
    const started = cpu.log.filter((line) => line.startsWith("start"));
    expect(started.slice(0, 3)).toEqual([
      "start Hello. 0",
      "start Second call. 0",
      `start ${PROMPT} 0`,
    ]);
    cpu.stop();
  });
});

describe("createPreparationQueue", () => {
  it("runs no more jobs at once than its limit", async () => {
    const queue = createPreparationQueue({ limit: 2 });
    let running = 0;
    let most = 0;
    let done = 0;
    for (let index = 0; index < 5; index++) {
      queue.add({
        job: async () => {
          most = Math.max(most, ++running);
          await Bun.sleep(10);
          running--;
          done++;
        },
      });
    }
    await Bun.sleep(100);
    expect({ most, done }).toEqual({ most: 2, done: 5 });
  });
});

describe("assertSpeaksAfterPickup", () => {
  it("passes a provider that plays the speech as it streams", async () => {
    const { silenceMs } = await assertSpeaksAfterPickup({
      call: async ({ tts, pickedUp, heard }) => {
        pickedUp();
        for await (const piece of tts.synthesizeStream({
          text: "Alert: the database is down.",
          locale: "en",
        })) {
          if (piece.audio.length > 0) heard();
          break;
        }
      },
    });
    expect(silenceMs).toBeLessThan(1000);
  });

  it("fails a provider that waits for a whole sentence after pickup", async () => {
    await expect(
      assertSpeaksAfterPickup({
        synthesisMs: 2500,
        call: async ({ tts, pickedUp, heard }) => {
          pickedUp();
          await tts.synthesize({
            text: "Alert: the database is down.",
            locale: "en",
          });
          heard();
        },
      }),
    ).rejects.toThrow("heard nothing");
  });
});
