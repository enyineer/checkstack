/**
 * The sound a caller hears while Checkstack transcribes their answer, thinks
 * about it and produces the first words of the reply: two soft piano notes that
 * ring out, repeated until the speech starts. 8 kHz 16-bit mono PCM, the format
 * of a phone line, so every provider that plays audio itself can use it and the
 * settings page can play exactly the same thing. The end of the cycle rings on
 * into its start, so it repeats without a break.
 */

const THINKING_SAMPLE_RATE = 8000;
/** One cycle: both notes and the time they take to fade. */
export const THINKING_CYCLE_MS = 4000;
/** The sound starts this long after the caller stopped talking, and not before. */
export const THINKING_DELAY_MS = 500;

/**
 * One cycle of the sound as 8 kHz 16-bit little-endian mono PCM. The recording
 * is loaded on first use, so it is not part of any page that does not play it.
 */
export async function thinkingSoundPcm(): Promise<Uint8Array<ArrayBuffer>> {
  const { THINKING_SOUND_BASE64 } = await import("./thinking-sound-data");
  return Uint8Array.from(
    atob(THINKING_SOUND_BASE64),
    (character) => character.codePointAt(0) ?? 0,
  );
}

/**
 * The first `ms` of 8 kHz PCM, faded to silence over the last `fadeMs`: for a
 * provider that can only play a clip to its end and must not wait long for it.
 */
export function shortenedPcm({
  pcm,
  ms,
  fadeMs,
}: {
  pcm: Uint8Array;
  ms: number;
  fadeMs: number;
}): Uint8Array<ArrayBuffer> {
  const out = pcm.slice(0, ms * 16);
  const view = new DataView(out.buffer);
  const samples = out.byteLength / 2;
  const fade = Math.min(samples, fadeMs * 8);
  for (let index = 0; index < fade; index++) {
    const offset = (samples - 1 - index) * 2;
    view.setInt16(
      offset,
      Math.round(view.getInt16(offset, true) * (index / fade)),
      true,
    );
  }
  return out;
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
