import { describe, expect, it } from "bun:test";
import { decodeToLinear, encodePcm16, silenceByte } from "./g711";
import {
  FRAME_MS,
  MAX_CATCH_UP_MS,
  PacedStream,
  SAMPLES_PER_FRAME,
  type OutgoingFrame,
} from "./pacer";

function stream() {
  const done: number[] = [];
  const paced = new PacedStream({
    sequenceNumber: 0,
    timestamp: 0,
    onDone: ({ id }) => done.push(id),
  });
  return { paced, done };
}

/** `frames` frames of one constant level. */
const level = ({ frames }: { frames: number }) =>
  encodePcm16({
    pcm: new Uint8Array(
      new Int16Array(frames * SAMPLES_PER_FRAME).fill(8000).buffer,
    ),
    law: "ulaw",
  });

const samplesOf = (frames: OutgoingFrame[]) =>
  frames.flatMap((frame) => [
    ...decodeToLinear({ data: frame.payload, law: "ulaw" }),
  ]);

describe("the send clock", () => {
  it("catches a short stall up with every frame, in step", () => {
    const { paced } = stream();
    const first = paced.due({ nowMs: 1000 });
    const later = paced.due({ nowMs: 1000 + MAX_CATCH_UP_MS });
    expect(first.map((frame) => frame.marker)).toEqual([true]);
    expect(later.map((frame) => frame.timestamp)).toEqual([
      160, 320, 480, 640, 800,
    ]);
    expect(later.some((frame) => frame.marker)).toBe(false);
  });

  it("skips what a long stall missed: the timestamp follows real time and marks the restart", () => {
    const { paced } = stream();
    paced.play({ id: 1, data: level({ frames: 10 }), loop: false });
    paced.due({ nowMs: 0 });
    const after = paced.due({ nowMs: 1000 });
    expect(after).toHaveLength(1);
    const [frame] = after;
    expect(frame!.marker).toBe(true);
    expect(frame!.sequenceNumber).toBe(1);
    expect(frame!.timestamp).toBe((1000 / FRAME_MS) * SAMPLES_PER_FRAME);
    // What was playing continues where it was: nothing of it is lost.
    let prompt = 2;
    for (let now = 1020; now <= 1400; now += FRAME_MS)
      prompt += paced.due({ nowMs: now }).filter((f) => f.prompt).length;
    expect(prompt).toBe(10);
  });
});

describe("fading out", () => {
  it("goes down smoothly to silence, without a step at either end", () => {
    const { paced, done } = stream();
    paced.play({ id: 7, data: level({ frames: 5 }), loop: true });
    const before = paced.due({ nowMs: 0 });
    paced.fadeOut({ ms: 200 });
    const faded: OutgoingFrame[] = [];
    for (let now = FRAME_MS; now <= 200; now += FRAME_MS)
      faded.push(...paced.due({ nowMs: now }));
    expect(done).toEqual([7]);
    const samples = [samplesOf(before).at(-1)!, ...samplesOf(faded)];
    let largestStep = 0;
    for (let index = 1; index < samples.length; index++) {
      expect(samples[index]!).toBeLessThanOrEqual(samples[index - 1]!);
      largestStep = Math.max(largestStep, samples[index - 1]! - samples[index]!);
    }
    // One step of mu-law at this level is 256.
    expect(largestStep).toBeLessThanOrEqual(256);
    expect(Math.abs(samples.at(-1)!)).toBeLessThanOrEqual(8);
    const next = paced.due({ nowMs: 220 });
    expect(next[0]!.payload[0]).toBe(silenceByte({ law: "ulaw" }));
  });
});
