import { describe, expect, it } from "bun:test";
import type { HeardKind } from "@checkstack/voice-common";
import { resumePointMs, sayInterruptible, type Segment } from "./barge-in";
import type { OverhearArgs, Utterance } from "./ear";

/** `ms` of speech-like or silent audio. */
function audio(parts: ReadonlyArray<[ms: number, level: number]>): Uint8Array {
  const samples = new Int16Array(parts.reduce((sum, [ms]) => sum + ms * 8, 0));
  let at = 0;
  for (const [ms, level] of parts) {
    samples.fill(level, at, at + ms * 8);
    at += ms * 8;
  }
  return new Uint8Array(samples.buffer);
}

const pieces = async function* (...list: Uint8Array[]) {
  yield* list;
};

/** A call that "plays" in real time, a hundredth of it, and ears to speak into. */
function harness() {
  const played: number[] = [];
  let end: (() => void) | undefined;
  let hangup = false;
  let press!: (digit: string) => void;
  let pressed: string | undefined;
  const ears: Array<{
    args: OverhearArgs;
    active: boolean;
    firstSoundAt: number | undefined;
    say: (utterance: Utterance | undefined) => void;
  }> = [];
  const falses: HeardKind[] = [];
  let verdict: { kind: HeardKind; text: string } = { kind: "speech", text: "stop" };
  let clock = 0;
  const call = {
    get hasEnded() {
      return hangup;
    },
    say: ({ pcm }: { pcm: Uint8Array }) => {
      const ms = pcm.length / 16;
      played.push(ms);
      const startedAt = clock;
      return new Promise<"completed" | "interrupted">((resolve) => {
        const timer = setTimeout(() => {
          clock = startedAt + ms;
          resolve("completed");
        }, ms / 20);
        end = () => {
          clearTimeout(timer);
          resolve("interrupted");
        };
      });
    },
    hush: () => end?.(),
    watchKeys: () => ({
      key: new Promise<string>((resolve) => (press = resolve)),
      get pressed() {
        return pressed;
      },
      release: () => {},
    }),
    overhear: (args: OverhearArgs) => {
      let resolve!: (value: Utterance | undefined) => void;
      const done = new Promise<Utterance | undefined>((found) => (resolve = found));
      const ear: (typeof ears)[number] = {
        args,
        active: false,
        firstSoundAt: undefined,
        say: resolve,
      };
      ears.push(ear);
      return {
        done,
        get active() {
          return ear.active;
        },
        partial: "",
        get firstSoundAt() {
          return ear.firstSoundAt;
        },
        cancel: () => resolve(undefined),
      };
    },
  };
  /** The caller's voice after `ms` of the piece being said. */
  const speakAt = (ms: number) => {
    clock += ms;
    ears.at(-1)!.args.onVoice?.();
    ears.at(-1)!.say({ pcm: new Uint8Array(), level: 900, ms: 600 });
  };
  const run = ({
    segments,
    stillOn = () => true,
  }: {
    segments: Segment[];
    stillOn?: () => boolean;
  }) =>
    sayInterruptible({
      call,
      segments,
      listen: () => ({ maxMs: 30_000 }),
      judge: async () => ({ ...verdict, confidence: 0.9 }),
      onFalse: ({ kind }) => falses.push(kind),
      stillOn,
      now: () => clock,
    });
  return {
    run,
    speakAt,
    played,
    falses,
    ears,
    judgeAs: (next: typeof verdict) => (verdict = next),
    press: (digit: string) => {
      pressed = digit;
      end?.();
      press(digit);
    },
    hangUp: () => {
      hangup = true;
      end?.();
    },
  };
}

const answerText = "The API is slow. Errors are rising.";
const twoSentences = () => audio([[1000, 8000], [300, 0], [1000, 8000]]);
const segments = (): Segment[] => [
  { text: answerText, speech: pieces(twoSentences()) },
  { text: "Anything else?", speech: pieces(audio([[500, 8000]])) },
];

describe("where an interrupted sentence starts over", () => {
  it("is after the last pause before the stop", () => {
    const pcm = twoSentences();
    expect(resumePointMs({ pcm, atMs: 1900 })).toBe(1300);
    expect(resumePointMs({ pcm, atMs: 900 })).toBe(0);
  });
});

describe("saying something the caller may speak over", () => {
  it("says everything when nobody speaks", async () => {
    const h = harness();
    expect(await h.run({ segments: segments() })).toEqual({
      kind: "done",
      noEcho: true,
    });
    expect(h.played).toEqual([2300, 500]);
  });

  it("knows an echo from a sound that began long after the call did", async () => {
    for (const { at, noEcho } of [
      { at: 300, noEcho: false },
      { at: 2700, noEcho: true },
    ]) {
      const h = harness();
      const said = h.run({ segments: segments() });
      h.ears[0]!.active = true;
      h.ears[0]!.firstSoundAt = at;
      expect(await said).toMatchObject({ kind: "done", noEcho });
    }
  });

  it("stops for the caller and keeps what they heard", async () => {
    const h = harness();
    const said = h.run({ segments: segments() });
    await Bun.sleep(5);
    h.speakAt(1700);
    expect(await said).toEqual({
      kind: "interrupted",
      text: "stop",
      confidence: 0.9,
      cutOff: { said: answerText, heard: "The API is slow." },
    });
    expect(h.played).toEqual([2300]);
    expect(h.falses).toEqual([]);
  });

  it("goes on from the interrupted sentence when it was nothing", async () => {
    const h = harness();
    h.judgeAs({ kind: "echo", text: "the api is slow" });
    const said = h.run({ segments: segments() });
    await Bun.sleep(5);
    h.speakAt(1900);
    expect(await said).toEqual({ kind: "done", noEcho: false });
    expect(h.played).toEqual([2300, 1000, 500]);
    expect(h.falses).toEqual(["echo"]);
  });

  it("does not count a listening sound against the line", async () => {
    const h = harness();
    h.judgeAs({ kind: "backchannel", text: "mhm" });
    const said = h.run({ segments: segments() });
    await Bun.sleep(5);
    h.speakAt(500);
    expect(await said).toEqual({ kind: "done", noEcho: false });
    expect(h.falses).toEqual([]);
  });

  it("is ended by a key and by the hang-up", async () => {
    const key = harness();
    const first = key.run({ segments: segments() });
    await Bun.sleep(5);
    key.press("1");
    expect(await first).toEqual({ kind: "digits", digits: "1" });
    const gone = harness();
    const second = gone.run({ segments: segments() });
    await Bun.sleep(5);
    gone.hangUp();
    expect(await second).toEqual({ kind: "hangup" });
  });

  it("hands over a voice that starts as the call finishes", async () => {
    const h = harness();
    const said = h.run({ segments: segments() });
    await Bun.sleep(5);
    h.ears[0]!.active = true;
    const result = await said;
    expect(result.kind === "done" && result.hearing !== undefined).toBe(true);
  });

  it("does not listen once voice may not interrupt", async () => {
    const h = harness();
    await h.run({ segments: segments(), stillOn: () => false });
    expect(h.ears).toHaveLength(0);
  });
});
