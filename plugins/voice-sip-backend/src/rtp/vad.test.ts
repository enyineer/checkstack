import { describe, expect, it } from "bun:test";
import {
  DEFAULT_HANGOVER_MS,
  EARLY_HANGOVER_MS,
  rmsOf,
  SpeechEndpointDetector,
  type EndpointDecision,
} from "./vad";

const FRAME_SAMPLES = 160;
const FRAME_MS = 20;

/** Deterministic pseudo-noise of a given amplitude. */
function noiseFrame({
  amplitude,
  seed,
}: {
  amplitude: number;
  seed: number;
}): Int16Array {
  const out = new Int16Array(FRAME_SAMPLES);
  let state = seed + 1;
  for (let index = 0; index < out.length; index++) {
    state = (state * 1_103_515_245 + 12_345) & 0x7f_ff_ff_ff;
    out[index] = Math.round(((state / 0x7f_ff_ff_ff) * 2 - 1) * amplitude);
  }
  return out;
}

/** A 300 Hz "voiced" frame (speech-like energy) of a given amplitude. */
function voiceFrame({
  amplitude,
  index,
}: {
  amplitude: number;
  index: number;
}): Int16Array {
  const out = new Int16Array(FRAME_SAMPLES);
  for (let sample = 0; sample < out.length; sample++) {
    out[sample] = Math.round(
      amplitude *
        Math.sin((2 * Math.PI * 300 * (index * FRAME_SAMPLES + sample)) / 8000),
    );
  }
  return out;
}

/** Run a script of segments through a detector: `[kind, frames]`. */
function run({
  detector,
  script,
}: {
  detector: SpeechEndpointDetector;
  script: Array<["noise" | "voice" | "quiet", number]>;
}): { decision: EndpointDecision | undefined; atMs: number | undefined } {
  let nowMs = 0;
  let frame = 0;
  for (const [kind, frames] of script) {
    for (let count = 0; count < frames; count++) {
      const samples =
        kind === "voice"
          ? voiceFrame({ amplitude: 6000, index: frame })
          : noiseFrame({ amplitude: kind === "noise" ? 120 : 15, seed: frame });
      nowMs += FRAME_MS;
      frame += 1;
      const decision = detector.push({ samples, nowMs });
      if (decision) return { decision, atMs: nowMs };
    }
  }
  return { decision: detector.decision, atMs: undefined };
}

const options = { noSpeechTimeoutMs: 3000, maxSpeechMs: 5000 };

describe("rmsOf", () => {
  it("is 0 for nothing and silence, and the amplitude over root two for a sine", () => {
    expect(rmsOf({ samples: new Int16Array(0) })).toBe(0);
    expect(rmsOf({ samples: new Int16Array(160) })).toBe(0);
    expect(
      rmsOf({ samples: voiceFrame({ amplitude: 10_000, index: 0 }) }),
    ).toBeCloseTo(7071, -2);
  });
});

describe("SpeechEndpointDetector", () => {
  it("ends a short answer after the quiet hangover", () => {
    const detector = new SpeechEndpointDetector(options, 0);
    // 0.4 s of line noise, 0.8 s of speech, then quiet.
    const { decision, atMs } = run({
      detector,
      script: [
        ["noise", 20],
        ["voice", 40],
        ["noise", 100],
      ],
    });
    expect(decision).toEqual({ kind: "speech", reason: "silence" });
    // Speech ended at 1.2 s; the hangover elapsed 900 ms later (frame granularity).
    expect(atMs).toBeGreaterThanOrEqual(1200 + DEFAULT_HANGOVER_MS - FRAME_MS);
    expect(atMs).toBeLessThanOrEqual(1200 + DEFAULT_HANGOVER_MS + FRAME_MS);
  });

  it("ignores a click (fewer loud frames than the start run) and keeps waiting", () => {
    const detector = new SpeechEndpointDetector(options, 0);
    const { decision } = run({
      detector,
      script: [
        ["noise", 10],
        ["voice", 2],
        ["noise", 20],
      ],
    });
    expect(decision).toBeUndefined();
    expect(detector.speaking).toBe(false);
  });

  it("bridges a short pause inside the answer (shorter than the hangover)", () => {
    const detector = new SpeechEndpointDetector(options, 0);
    // speech, 0.4 s pause, speech again, then quiet: ONE answer.
    const { decision, atMs } = run({
      detector,
      script: [
        ["voice", 20],
        ["noise", 20],
        ["voice", 20],
        ["noise", 100],
      ],
    });
    expect(decision).toEqual({ kind: "speech", reason: "silence" });
    // 0.4 + 0.4 + 0.4 s of audio, plus the hangover after the last voiced frame.
    expect(atMs).toBeGreaterThan(1200 + DEFAULT_HANGOVER_MS - 2 * FRAME_MS);
  });

  it("gives up when nobody speaks within the no-speech timeout", () => {
    const detector = new SpeechEndpointDetector(options, 0);
    const { decision, atMs } = run({ detector, script: [["noise", 400]] });
    expect(decision).toEqual({ kind: "no_speech" });
    expect(atMs).toBe(3000);
  });

  it("stops a long monologue at the maximum duration", () => {
    const detector = new SpeechEndpointDetector(
      { ...options, maxSpeechMs: 2000 },
      0,
    );
    const { decision, atMs } = run({ detector, script: [["voice", 500]] });
    expect(decision).toEqual({ kind: "speech", reason: "max_duration" });
    expect(atMs).toBeGreaterThanOrEqual(2000);
    expect(atMs).toBeLessThanOrEqual(2000 + 3 * FRAME_MS + FRAME_MS);
  });

  it("does not treat a noisy line as speech (the floor adapts)", () => {
    const detector = new SpeechEndpointDetector(options, 0);
    let nowMs = 0;
    for (let index = 0; index < 100; index++) {
      nowMs += FRAME_MS;
      detector.push({
        samples: noiseFrame({ amplitude: 200, seed: index }),
        nowMs,
      });
    }
    expect(detector.speaking).toBe(false);
    expect(detector.threshold).toBeGreaterThanOrEqual(300);
  });

  it("ends by the clock when the far end stops sending audio (silence suppression)", () => {
    const detector = new SpeechEndpointDetector(options, 0);
    run({ detector, script: [["voice", 25]] }); // speech until 0.5 s, then no packets at all
    expect(detector.speaking).toBe(true);
    expect(detector.tick({ nowMs: 500 + 800 })).toBeUndefined();
    expect(detector.tick({ nowMs: 500 + DEFAULT_HANGOVER_MS })).toEqual({
      kind: "speech",
      reason: "silence",
    });
  });

  it("times out by the clock when no audio arrives at all", () => {
    const detector = new SpeechEndpointDetector(options, 1000);
    expect(detector.tick({ nowMs: 3999 })).toBeUndefined();
    expect(detector.tick({ nowMs: 4000 })).toEqual({ kind: "no_speech" });
  });

  it("keeps its first decision", () => {
    const detector = new SpeechEndpointDetector(options, 0);
    detector.tick({ nowMs: 3000 });
    expect(
      detector.push({
        samples: voiceFrame({ amplitude: 6000, index: 0 }),
        nowMs: 3020,
      }),
    ).toEqual({ kind: "no_speech" });
  });
});

describe("the speech engine judges the answer finished", () => {
  const speaking = () => {
    const detector = new SpeechEndpointDetector(options, 0);
    run({
      detector,
      script: [
        ["noise", 10],
        ["voice", 20],
      ],
    });
    return detector;
  };
  const lastLoud = 600;

  it("ends the answer after the short quiet, never sooner", () => {
    const detector = speaking();
    detector.turnEnded();
    expect(detector.tick({ nowMs: lastLoud + 20 })).toBeUndefined();
    expect(
      detector.tick({ nowMs: lastLoud + EARLY_HANGOVER_MS - 1 }),
    ).toBeUndefined();
    expect(detector.tick({ nowMs: lastLoud + EARLY_HANGOVER_MS })).toEqual({
      kind: "speech",
      reason: "end_of_turn",
    });
    expect(EARLY_HANGOVER_MS).toBeLessThan(DEFAULT_HANGOVER_MS);
  });

  it("forgets it when the caller speaks on", () => {
    const detector = speaking();
    detector.turnEnded();
    detector.push({
      samples: voiceFrame({ amplitude: 6000, index: 40 }),
      nowMs: lastLoud + 400,
    });
    expect(
      detector.tick({ nowMs: lastLoud + 400 + EARLY_HANGOVER_MS }),
    ).toBeUndefined();
    expect(
      detector.tick({ nowMs: lastLoud + 400 + DEFAULT_HANGOVER_MS }),
    ).toEqual({ kind: "speech", reason: "silence" });
  });

  it("waits the full quiet without it", () => {
    const detector = speaking();
    expect(
      detector.tick({ nowMs: lastLoud + EARLY_HANGOVER_MS }),
    ).toBeUndefined();
  });
});
