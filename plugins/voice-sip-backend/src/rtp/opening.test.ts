/** When the first words start after a pick-up, with a clock the test sets. */
import { describe, expect, it } from "bun:test";
import { OpeningPause } from "./opening";

type Sound = "silence" | "speech" | "hiss" | "noise" | "nothing";

const LEVEL = { silence: 0, speech: 6000, hiss: 100, noise: 2000 };

/** The time speech starts for a callee who sends `soundAt(ms)` every 20 ms. */
function startsAt(soundAt: (ms: number) => Sound): number {
  const opening = new OpeningPause({ answeredAt: 0, minMs: 1200, maxMs: 3000 });
  for (let nowMs = 0; nowMs <= 5000; nowMs += 20) {
    const sound = soundAt(nowMs);
    if (sound !== "nothing") {
      const samples = new Int16Array(160);
      for (let index = 0; index < samples.length; index++)
        samples[index] = index % 2 === 0 ? LEVEL[sound] : -LEVEL[sound];
      opening.push({ samples, nowMs });
    }
    if (opening.isOver({ nowMs })) return nowMs;
  }
  throw new Error("Speech never started");
}

const between =
  (from: number, to: number, otherwise: Sound = "silence") =>
  (ms: number): Sound =>
    ms >= from && ms < to ? "speech" : otherwise;

describe("the pause after the pick-up", () => {
  it("is the minimum on a silent line, a quiet hiss, or no audio at all", () => {
    expect(startsAt(() => "silence")).toBe(1200);
    expect(startsAt(() => "hiss")).toBe(1200);
    expect(startsAt(() => "nothing")).toBe(1200);
  });

  it("waits for a greeting that is being spoken, then half a second of quiet", () => {
    const at = startsAt(between(900, 1600));
    expect(at).toBeGreaterThanOrEqual(2080);
    expect(at).toBeLessThanOrEqual(2120);
  });

  it("does not wait for a greeting that is long over", () => {
    expect(startsAt(between(100, 500))).toBe(1200);
  });

  it("waits again for a second hello", () => {
    const sound = (ms: number): Sound =>
      (ms >= 0 && ms < 300) || (ms >= 1100 && ms < 1400) ? "speech" : "silence";
    expect(startsAt(sound)).toBeGreaterThanOrEqual(1880);
  });

  it("also ends a greeting after which no audio arrives any more", () => {
    expect(startsAt(between(900, 1400, "nothing"))).toBeLessThanOrEqual(1900);
  });

  it("never waits longer than the maximum, for a talker or constant noise", () => {
    expect(startsAt(() => "speech")).toBe(3000);
    expect(startsAt(() => "noise")).toBe(3000);
  });
});
