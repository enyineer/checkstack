import { describe, expect, it } from "bun:test";
import { createEar, type OverhearArgs } from "./ear";

const frame = (level: number) =>
  Int16Array.from({ length: 160 }, (_, index) => (index % 2 ? level : -level));

function ear(args: Partial<OverhearArgs> = {}) {
  let listener!: (value: { samples: Int16Array }) => void;
  let end!: () => void;
  let clock = 0;
  let voices = 0;
  const hearing = createEar({
    voiceMs: 100,
    maxMs: 30_000,
    subscribe: (given) => {
      listener = given.listener;
      return () => {};
    },
    ended: (done) => {
      end = done;
      return () => {};
    },
    onVoice: () => voices++,
    now: () => clock,
    ...args,
  });
  const feed = ({ ms, level }: { ms: number; level: number }) => {
    for (let at = 0; at < ms; at += 20) {
      clock += 20;
      listener({ samples: frame(level) });
    }
  };
  return { hearing, feed, end: () => end(), voices: () => voices };
}

describe("overhearing the caller", () => {
  it("tells of sustained voice and hands over the utterance", async () => {
    const e = ear();
    e.feed({ ms: 400, level: 20 });
    e.feed({ ms: 100, level: 5000 });
    expect(e.voices()).toBe(0);
    e.feed({ ms: 100, level: 5000 });
    expect(e.voices()).toBe(1);
    e.feed({ ms: 1000, level: 20 });
    const utterance = await e.hearing.done;
    expect(utterance?.level).toBe(5000);
    // The pre-roll is kept, the long quiet before it is not.
    expect(utterance!.pcm.length).toBeLessThan((300 + 200 + 1000) * 16);
  });

  it("drops a sound too short to be somebody talking and listens on", async () => {
    const e = ear();
    e.feed({ ms: 80, level: 5000 });
    e.feed({ ms: 1200, level: 20 });
    expect(e.voices()).toBe(0);
    expect(e.hearing.active).toBe(false);
    e.feed({ ms: 300, level: 5000 });
    expect(e.voices()).toBe(1);
    e.hearing.cancel();
    expect(await e.hearing.done).toBeUndefined();
  });

  it("does not hear anything quieter than the line's echo", () => {
    const e = ear({ minLevel: 3000 });
    e.feed({ ms: 400, level: 2000 });
    expect(e.voices()).toBe(0);
    e.hearing.cancel();
  });

  it("waits longer when the words so far leave the sentence open", async () => {
    let partial!: (args: { text: string }) => void;
    const e = ear({
      isUnfinished: ({ text }) => text.endsWith("and"),
      openStream: ({ onPartial, onEndOfTurn }) => {
        partial = onPartial!;
        void onEndOfTurn;
        return { push: () => {}, finish: async () => undefined, abort: () => {} };
      },
    });
    e.feed({ ms: 300, level: 5000 });
    partial({ text: "what is wrong and" });
    e.feed({ ms: 1200, level: 20 });
    expect(e.hearing.active).toBe(true);
    e.feed({ ms: 400, level: 20 });
    expect(await e.hearing.done).toBeDefined();
  });

  it("ends with the call", async () => {
    const e = ear();
    e.end();
    expect(await e.hearing.done).toBeUndefined();
  });
});
