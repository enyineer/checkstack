import { describe, expect, it } from "bun:test";
import type { HeardKind, SpeechReply } from "@checkstack/voice-common";
import type { OverhearArgs, Overhearing, Utterance } from "./ear";
import type { Thinking } from "./outbound-call";
import { awaitReply, type Part } from "./turn";

const wait = (ms: number) => Bun.sleep(ms);

/** A wait, ears the test speaks into, and work the test answers. */
function harness() {
  const log: string[] = [];
  let interrupt!: (by: { reason: "hangup" } | { reason: "digits"; digits: string }) => void;
  const thinking: Thinking = {
    interrupted: new Promise((resolve) => (interrupt = resolve)),
    pressed: undefined,
    interject: async () => false,
    hold: () => log.push("hold"),
    resume: () => log.push("resume"),
    stop: async () => {},
  };
  const ears: Array<{
    args: OverhearArgs;
    active: boolean;
    say: (utterance: Utterance) => void;
    cancelled: boolean;
  }> = [];
  const overhear = (args: OverhearArgs): Overhearing => {
    let resolve!: (value: Utterance | undefined) => void;
    const done = new Promise<Utterance | undefined>((found) => (resolve = found));
    const ear = { args, active: false, say: resolve, cancelled: false };
    ears.push(ear);
    return {
      done,
      get active() {
        return ear.active;
      },
      partial: "",
      cancel: () => {
        ear.cancelled = true;
        resolve(undefined);
      },
    };
  };
  const asked: Array<{
    part: Part;
    matchText: string;
    signal: AbortSignal;
    answer: (reply: SpeechReply | undefined) => void;
  }> = [];
  const work = ({
    part,
    matchText,
    signal,
    asked: tell,
  }: {
    part: Part;
    matchText: string;
    signal: AbortSignal;
    asked: () => void;
  }) =>
    new Promise<{ reply: SpeechReply | undefined }>((resolve) => {
      tell();
      asked.push({ part, matchText, signal, answer: (reply) => resolve({ reply }) });
    });
  const falses: HeardKind[] = [];
  /** What each utterance is judged to be, by its length in ms. */
  const heard = new Map<number, { kind: HeardKind; text: string }>();
  const utter = ({
    text,
    kind = "speech",
    ms = 500 + heard.size,
  }: {
    text: string;
    kind?: HeardKind;
    ms?: number;
  }) => {
    heard.set(ms, { kind, text });
    const ear = ears.at(-1)!;
    ear.args.onVoice?.();
    ear.say({ pcm: new Uint8Array(), level: 1000, ms });
  };
  const run = ({
    first = "what is wrong",
    maxMs = 30_000,
    actionQuietMs = 0,
  }: { first?: string; maxMs?: number; actionQuietMs?: number } = {}) =>
    awaitReply({
      thinking,
      first: Promise.resolve({ text: first, confidence: 0.9 }),
      firstMs: 1000,
      maxMs,
      lastHeardAt: performance.now(),
      overhear,
      listen: () => ({}),
      judge: async (utterance) => ({
        ...heard.get(utterance.ms)!,
        confidence: 0.8,
      }),
      onFalse: ({ kind }) => falses.push(kind),
      mayHold: () => true,
      work,
      actionQuietMs,
    });
  return { log, ears, asked, falses, utter, run, interrupt: () => interrupt };
}

const answer: SpeechReply = { kind: "speak", text: "Since noon." };

describe("a turn the caller goes on with", () => {
  it("stops the running request and asks once with everything, in order", async () => {
    const h = harness();
    const turn = h.run();
    await wait(5);
    h.utter({ text: "and since when" });
    await wait(5);
    expect(h.log).toEqual(["hold", "resume"]);
    expect(h.asked.map((entry) => entry.part.text)).toEqual([
      "what is wrong",
      "what is wrong and since when",
    ]);
    expect(h.asked[0]!.signal.aborted).toBe(true);
    expect(h.asked[1]!.matchText).toBe("and since when");
    // The stopped request answering late changes nothing.
    h.asked[0]!.answer({ kind: "speak", text: "stale" });
    h.asked[1]!.answer(answer);
    expect(await turn).toMatchObject({
      kind: "answer",
      text: "what is wrong and since when",
      continued: 1,
      stoppedRequests: 1,
      result: { reply: answer },
    });
    expect(h.ears.at(-1)!.cancelled).toBe(true);
  });

  it("holds an answer that arrives while a sound is still being made", async () => {
    const h = harness();
    const turn = h.run();
    await wait(5);
    h.ears[0]!.active = true;
    h.asked[0]!.answer(answer);
    await wait(10);
    h.utter({ text: "no wait" });
    await wait(10);
    expect(h.asked).toHaveLength(2);
    h.asked[1]!.answer(answer);
    expect(await turn).toMatchObject({ text: "what is wrong no wait" });
  });

  it("joins at most three times", async () => {
    const h = harness();
    const turn = h.run();
    for (const text of ["one", "two", "three"]) {
      await wait(5);
      h.utter({ text });
    }
    await wait(5);
    expect(h.ears).toHaveLength(3);
    h.asked.at(-1)!.answer(answer);
    expect(await turn).toMatchObject({
      text: "what is wrong one two three",
      continued: 3,
    });
  });

  it("stops listening when the step's speaking time is used up", async () => {
    const h = harness();
    const turn = h.run({ maxMs: 1500 });
    await wait(5);
    expect(h.ears[0]!.args.maxMs).toBe(500);
    h.utter({ text: "and more", ms: 600 });
    await wait(5);
    expect(h.ears).toHaveLength(1);
    h.asked.at(-1)!.answer(answer);
    await turn;
  });
});

describe("sounds that are no turn", () => {
  it("goes on with the running answer after noise, echo and agreement", async () => {
    const h = harness();
    const turn = h.run();
    for (const kind of ["nothing", "echo", "backchannel"] as const) {
      await wait(5);
      h.utter({ text: "x", kind });
    }
    await wait(5);
    expect(h.asked).toHaveLength(1);
    expect(h.asked[0]!.signal.aborted).toBe(false);
    expect(h.falses).toEqual(["nothing", "echo"]);
    expect(h.log.filter((entry) => entry === "resume")).toHaveLength(3);
    h.asked[0]!.answer(answer);
    expect(await turn).toMatchObject({ continued: 0, result: { reply: answer } });
  });
});

describe("actions", () => {
  it("waits for the caller to stay quiet before it counts", async () => {
    const h = harness();
    const started = performance.now();
    const turn = h.run({ first: "i take it", actionQuietMs: 200 });
    await wait(5);
    h.asked[0]!.answer({ kind: "intent", intent: "acknowledge" });
    await turn;
    expect(performance.now() - started).toBeGreaterThanOrEqual(195);
  });

  it("can be taken back while it waits", async () => {
    const h = harness();
    const turn = h.run({ first: "i take it", actionQuietMs: 200 });
    await wait(5);
    h.asked[0]!.answer(undefined);
    await wait(30);
    h.utter({ text: "no wait pass it on" });
    await wait(5);
    expect(h.asked[0]!.signal.aborted).toBe(true);
    expect(h.asked[1]!.matchText).toBe("no wait pass it on");
    h.asked[1]!.answer({ kind: "intent", intent: "escalate" });
    expect(await turn).toMatchObject({
      result: { reply: { intent: "escalate" } },
    });
  });
});

describe("keys and the hang-up", () => {
  it("end the turn at once and stop the request", async () => {
    for (const by of [
      { reason: "hangup" as const },
      { reason: "digits" as const, digits: "1" },
    ]) {
      const h = harness();
      const turn = h.run();
      await wait(5);
      h.interrupt()(by);
      expect((await turn).kind).toBe(by.reason === "hangup" ? "hangup" : "digits");
      expect(h.asked[0]!.signal.aborted).toBe(true);
      expect(h.ears[0]!.cancelled).toBe(true);
    }
  });
});
