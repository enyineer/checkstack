/**
 * Telephony audio helpers shared by TTS engines and providers: parse a WAV,
 * resample to 8 kHz and encode G.711 mu-law. Pure functions over bytes.
 */

export const TELEPHONY_SAMPLE_RATE = 8000;

export interface Pcm16 {
  samples: Int16Array;
  sampleRate: number;
}

/** Parse a RIFF/WAVE file with mono (or first-channel of stereo) 16-bit PCM. */
export function parseWavPcm16({ wav }: { wav: Uint8Array }): Pcm16 {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const tag = (offset: number) =>
    String.fromCodePoint(...wav.subarray(offset, offset + 4));
  if (wav.byteLength < 44 || tag(0) !== "RIFF" || tag(8) !== "WAVE") {
    throw new Error("Not a WAV file");
  }
  let offset = 12;
  let channels = 1;
  let sampleRate = 0;
  let bits = 0;
  while (offset + 8 <= wav.byteLength) {
    const id = tag(offset);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === "fmt ") {
      const format = view.getUint16(body, true);
      channels = view.getUint16(body + 2, true);
      sampleRate = view.getUint32(body + 4, true);
      bits = view.getUint16(body + 14, true);
      if (format !== 1 || bits !== 16)
        throw new Error("Only 16-bit PCM WAV is supported");
    } else if (id === "data") {
      if (sampleRate === 0) throw new Error("WAV data before fmt chunk");
      // Streamed WAV (espeak --stdout) may declare 0xFFFFFFFF or 0: take the rest.
      const available = wav.byteLength - body;
      const length = size === 0 || size > available ? available : size;
      const frames = Math.floor(length / (2 * channels));
      const samples = new Int16Array(frames);
      for (let i = 0; i < frames; i++) {
        samples[i] = view.getInt16(body + i * 2 * channels, true);
      }
      return { samples, sampleRate };
    }
    offset = body + size + (size % 2);
  }
  throw new Error("WAV has no data chunk");
}

/**
 * Resample to `targetRate`. Downsampling averages the source window of each
 * output sample (a box filter against aliasing); upsampling interpolates.
 */
export function resamplePcm16({
  pcm,
  targetRate = TELEPHONY_SAMPLE_RATE,
}: {
  pcm: Pcm16;
  targetRate?: number;
}): Pcm16 {
  if (pcm.sampleRate === targetRate) return pcm;
  const ratio = pcm.sampleRate / targetRate;
  const outLength = Math.floor(pcm.samples.length / ratio);
  const out = new Int16Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const start = i * ratio;
    if (ratio > 1) {
      const from = Math.floor(start);
      const to = Math.min(
        pcm.samples.length,
        Math.max(from + 1, Math.floor(start + ratio)),
      );
      let sum = 0;
      for (let j = from; j < to; j++) sum += pcm.samples[j]!;
      out[i] = Math.round(sum / (to - from));
    } else {
      const j = Math.floor(start);
      const frac = start - j;
      const a = pcm.samples[j]!;
      const b = pcm.samples[Math.min(j + 1, pcm.samples.length - 1)]!;
      out[i] = Math.round(a + (b - a) * frac);
    }
  }
  return { samples: out, sampleRate: targetRate };
}

/** Little-endian bytes of 16-bit samples. */
export function pcm16ToBytes({ samples }: { samples: Int16Array }): Uint8Array {
  const out = new Uint8Array(samples.length * 2);
  const view = new DataView(out.buffer);
  for (const [i, sample] of samples.entries())
    view.setInt16(i * 2, sample, true);
  return out;
}

/** 16-bit little-endian bytes back to samples. */
export function bytesToPcm16({ bytes }: { bytes: Uint8Array }): Int16Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Int16Array(Math.floor(bytes.byteLength / 2));
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true);
  return out;
}

/**
 * Upsample audio that arrives in pieces, with the same result as
 * {@link resamplePcm16} over the whole: the sample before a piece boundary is
 * held until the next one is known. `flush` returns what is still held.
 */
export function createStreamingUpsampler({
  sourceRate,
  targetRate,
}: {
  sourceRate: number;
  targetRate: number;
}): {
  push(args: { samples: Int16Array }): Int16Array;
  flush(): Int16Array;
} {
  if (targetRate < sourceRate) {
    throw new Error("The streaming resampler only upsamples.");
  }
  const ratio = sourceRate / targetRate;
  /** Input not yet consumed; `held[0]` is input sample number `dropped`. */
  let held = new Int16Array(0);
  let dropped = 0;
  let produced = 0;

  const emit = ({ final }: { final: boolean }): Int16Array => {
    const total = dropped + held.length;
    const limit = Math.floor(total / ratio);
    const out: number[] = [];
    while (produced < limit) {
      const position = produced * ratio;
      const j = Math.floor(position);
      // The next input sample is needed to interpolate, unless this is the end.
      if (!final && j + 1 >= total) break;
      const a = held[j - dropped]!;
      const b = held[Math.min(j + 1, total - 1) - dropped]!;
      out.push(Math.round(a + (b - a) * (position - j)));
      produced += 1;
    }
    const keepFrom = Math.min(Math.floor(produced * ratio), total);
    held = held.slice(keepFrom - dropped);
    dropped = keepFrom;
    return Int16Array.from(out);
  };

  return {
    push({ samples }) {
      const joined = new Int16Array(held.length + samples.length);
      joined.set(held);
      joined.set(samples, held.length);
      held = joined;
      return emit({ final: false });
    },
    flush: () => emit({ final: true }),
  };
}
