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
    expect(engine.asked).toEqual([OPENING, "Hello.", PROMPT]);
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

  it("prepares what can follow a question while the question plays", async () => {
    const engine = fake({ delayMs: () => 20 });
    const speech = speechOf(engine.tts);
    await Bun.sleep(80);
    expect(engine.asked).not.toContain("Thanks.");
    await heard(speech, PROMPT);
    await Bun.sleep(60);
    expect(engine.asked).toContain("Thanks.");
    const pressed = performance.now();
    await heard(speech, "Thanks.");
    expect(performance.now() - pressed).toBeLessThan(10);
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

describe("createPreparationQueue", () => {
  it("runs no more jobs at once than its limit", async () => {
    const queue = createPreparationQueue({ limit: 2 });
    let running = 0;
    let most = 0;
    let done = 0;
    for (let index = 0; index < 5; index++) {
      queue.add(async () => {
        most = Math.max(most, ++running);
        await Bun.sleep(10);
        running--;
        done++;
      });
    }
    await Bun.sleep(100);
    expect({ most, done }).toEqual({ most: 2, done: 5 });
  });
});
