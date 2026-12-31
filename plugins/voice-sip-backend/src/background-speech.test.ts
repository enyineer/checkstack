/**
 * People talking near the phone. Real speech (the recording the phone server
 * test uses) is the caller; the same voice, far quieter and shifted, talks
 * without a break around them for 30 seconds. A fake clock plays it.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "bun:test";
import { createEar, type Utterance } from "./ear";
import {
  callerOnly,
  rmsOf,
  SOFT_VOICE_DROP_DB,
  SOFT_VOICE_MS,
} from "./rtp/vad";

const FRAME = 160;

/** The recording without the quiet around it. */
function recording(): Int16Array {
  const wav = readFileSync(
    join(
      import.meta.dir,
      "../../../test-fixtures/it/asterisk/sounds/yes-i-will-take-it.wav",
    ),
  );
  const data = wav.indexOf("data") + 8;
  const all = new Int16Array(
    wav.buffer.slice(wav.byteOffset + data, wav.byteOffset + wav.length),
  );
  const loud: number[] = [];
  for (let at = 0; at + FRAME <= all.length; at += FRAME) {
    if (rmsOf({ samples: all.subarray(at, at + FRAME) }) > 300) loud.push(at);
  }
  return all.slice(loud[0], loud.at(-1)! + FRAME);
}

const SPEECH = recording();
const SPEECH_MS = SPEECH.length / 8;

/** 30 seconds: the caller from each of `at` (ms), others `db` below all along. */
function line({
  at,
  db,
  volume = 1,
  totalMs = 30_000,
}: {
  at: number[];
  db?: number;
  volume?: number;
  totalMs?: number;
}): Int16Array {
  const mixed = new Int16Array(totalMs * 8);
  const add = (from: number, offset: number, gain: number) => {
    const value = mixed[from]! + SPEECH[offset]! * gain;
    mixed[from] = Math.max(-32_768, Math.min(32_767, Math.round(value)));
  };
  if (db !== undefined) {
    const gain = volume * 10 ** (db / 20);
    const shift = Math.round(SPEECH.length / 3);
    for (let index = 0; index < mixed.length; index++)
      add(index, (index + shift) % SPEECH.length, gain);
  }
  for (const start of at) {
    for (let index = 0; index < SPEECH.length; index++)
      add(start * 8 + index, index, volume);
  }
  return mixed;
}

/** Every utterance an ear hears on this line, with when it ended. */
async function heard({
  audio,
  callerLevel,
}: {
  audio: Int16Array;
  callerLevel?: number;
}) {
  let clock = 0;
  let listener: ((args: { samples: Int16Array }) => void) | undefined;
  const found: Array<Utterance & { endedAt: number }> = [];
  let at = 0;
  while (at + FRAME <= audio.length) {
    let done: Utterance | undefined;
    const ear = createEar({
      subscribe: ({ listener: next }) => {
        listener = next;
        return () => (listener = undefined);
      },
      ended: () => () => {},
      voiceMs: 250,
      maxMs: 20_000,
      callerLevel,
      now: () => clock,
    });
    void ear.done.then((utterance) => (done = utterance));
    while (listener && at + FRAME <= audio.length) {
      clock += 20;
      listener({ samples: audio.slice(at, at + FRAME) });
      at += FRAME;
    }
    await Promise.resolve();
    if (done) found.push({ ...done, endedAt: clock });
    else ear.cancel();
  }
  return found;
}

/** Milliseconds of audible sound. */
function audibleMs(pcm: Uint8Array): number {
  const samples = new Int16Array(new Uint8Array(pcm).buffer);
  let frames = 0;
  for (let at = 0; at < samples.length; at += FRAME)
    if (rmsOf({ samples: samples.subarray(at, at + FRAME) }) > 300) frames++;
  return frames * 20;
}

const callerPcm = () => new Uint8Array(SPEECH.slice().buffer);

const CALLER_AT = 2000;

describe("others talking while the caller answers", () => {
  for (const db of [-10, -15, -20]) {
    it(`ends the answer and drops them (${db} dB)`, async () => {
      // A loud voice, so the others stay audible even 20 dB below it.
      const [first] = await heard({
        audio: line({ at: [CALLER_AT], db, volume: 1 }),
      });
      const stopped = CALLER_AT + SPEECH_MS;
      expect(first!.endedAt).toBeGreaterThanOrEqual(stopped);
      // Others less than 18 dB below pass for the end of the sentence, but not for long.
      expect(first!.endedAt).toBeLessThan(stopped + SOFT_VOICE_MS + 1100);
      const own = callerOnly({ pcm: first!.pcm }) ?? first!.pcm;
      // The caller's words are all there, and hardly anything else.
      expect(audibleMs(own)).toBeGreaterThan(audibleMs(callerPcm()) * 0.8);
      expect(audibleMs(own)).toBeLessThan(
        SPEECH_MS + (db > -SOFT_VOICE_DROP_DB ? SOFT_VOICE_MS + 900 : 900),
      );
    });

    it(`never starts on them once the caller's voice is known (${db} dB)`, async () => {
      const [alone] = await heard({ audio: line({ at: [CALLER_AT] }) });
      const utterances = await heard({
        audio: line({ at: [12_000], db }),
        callerLevel: alone!.speechLevel,
      });
      expect(utterances).toHaveLength(1);
      expect(utterances[0]!.endedAt).toBeGreaterThan(12_000);
      expect(utterances[0]!.endedAt).toBeLessThan(
        12_000 +
          SPEECH_MS +
          (db > -SOFT_VOICE_DROP_DB ? SOFT_VOICE_MS + 1100 : 2000),
      );
    });
  }

  it("still hears a caller who goes on", async () => {
    const [alone] = await heard({ audio: line({ at: [CALLER_AT] }) });
    const again = CALLER_AT + Math.round(SPEECH_MS) + 2500;
    const utterances = await heard({
      audio: line({ at: [CALLER_AT, again], db: -15 }),
      callerLevel: alone!.speechLevel,
    });
    expect(utterances).toHaveLength(2);
    expect(utterances[1]!.endedAt).toBeGreaterThan(again);
  });

  // Real speakers do this: at a limit of 8 dB a third of them were cut off.
  it("does not cut off a sentence that ends softly", async () => {
    const audio = line({ at: [CALLER_AT] });
    const softly = CALLER_AT * 8 + SPEECH.length;
    for (let index = 0; index < SPEECH.length; index++)
      audio[softly + index] = Math.round(SPEECH[index]! * 10 ** (-12 / 20));
    const [first] = await heard({ audio });
    const softMs = Math.min(SPEECH_MS, SOFT_VOICE_MS);
    expect(first!.endedAt).toBeGreaterThan(CALLER_AT + SPEECH_MS + softMs * 0.9);
    const own = callerOnly({ pcm: first!.pcm }) ?? first!.pcm;
    const said = audibleMs(new Uint8Array(audio.slice().buffer));
    expect(audibleMs(own)).toBeGreaterThan(said * 0.9);
  });

  it("still hears a soft-spoken caller on a quiet line", async () => {
    const utterances = await heard({
      audio: line({ at: [CALLER_AT], volume: 0.15 }),
    });
    expect(utterances).toHaveLength(1);
    expect(utterances[0]!.pcm.length / 16).toBeGreaterThan(SPEECH_MS * 0.8);
    expect(callerOnly({ pcm: utterances[0]!.pcm })).toBeUndefined();
  });
});
