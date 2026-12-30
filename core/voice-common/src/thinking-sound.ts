/**
 * The sound a caller hears while Checkstack transcribes their answer, thinks
 * about it and produces the first words of the reply: two soft notes, then a
 * rest, repeated until the speech starts. Generated in code (8 kHz 16-bit mono
 * PCM, the format of a phone line), so every provider that plays audio itself
 * can use it and the settings page can play exactly the same thing.
 *
 * Deliberately unlike everything else on a call: rising notes at a fraction of
 * the level of speech, where the "not ready" tone is two loud joined halves and
 * ringing and busy signals are one steady frequency.
 */

const THINKING_SAMPLE_RATE = 8000;
/** One cycle: both notes and the rest after them. */
export const THINKING_CYCLE_MS = 1600;
/** The sound starts this long after the caller stopped talking, and not before. */
export const THINKING_DELAY_MS = 500;

const AMPLITUDE = 2200;
const ATTACK_MS = 40;
const RELEASE_MS = 140;

/** G4 and C5: low and warm, still inside what a phone line carries. */
const NOTES = [
  { atMs: 0, ms: 240, hz: 392 },
  { atMs: 320, ms: 300, hz: 523.25 },
] as const;

const samplesOf = (ms: number) =>
  Math.round((ms * THINKING_SAMPLE_RATE) / 1000);

/** A soft raised-cosine ramp from 0 to 1, so no note starts or ends with a click. */
const ramp = (position: number) =>
  position >= 1 ? 1 : (1 - Math.cos(Math.PI * Math.max(0, position))) / 2;

/** One cycle of the sound as 8 kHz 16-bit little-endian mono PCM. */
export function thinkingSoundPcm(): Uint8Array {
  const samples = new Int16Array(samplesOf(THINKING_CYCLE_MS));
  for (const note of NOTES) {
    const start = samplesOf(note.atMs);
    const length = samplesOf(note.ms);
    for (let index = 0; index < length; index++) {
      const envelope =
        ramp(index / samplesOf(ATTACK_MS)) *
        ramp((length - 1 - index) / samplesOf(RELEASE_MS));
      samples[start + index] = Math.round(
        AMPLITUDE *
          envelope *
          Math.sin((2 * Math.PI * note.hz * index) / THINKING_SAMPLE_RATE),
      );
    }
  }
  return new Uint8Array(samples.buffer);
}

/** A mono 16-bit WAV file around 8 kHz PCM (a browser or a phone vendor can play it). */
export function phoneWav({ pcm }: { pcm: Uint8Array }): Uint8Array {
  const out = new Uint8Array(44 + pcm.byteLength);
  const view = new DataView(out.buffer);
  const text = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index++)
      out[offset + index] = value.codePointAt(index) ?? 0;
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + pcm.byteLength, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, THINKING_SAMPLE_RATE, true);
  view.setUint32(28, THINKING_SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, pcm.byteLength, true);
  out.set(pcm, 44);
  return out;
}
