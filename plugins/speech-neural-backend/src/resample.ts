import { TELEPHONY_SAMPLE_RATE } from "@checkstack/voice-backend-api";

/**
 * Windowed-sinc resampling of float audio (the model's 24 kHz) to the 8 kHz of
 * a telephone line, with a low-pass at the target Nyquist frequency so nothing
 * aliases. Plus silence trimming, so chunks played one after the other do not
 * leave gaps between them.
 */
const HALF_WIDTH = 16;

export function resampleFloat({
  samples,
  from,
  to = TELEPHONY_SAMPLE_RATE,
}: {
  samples: Float32Array;
  from: number;
  to?: number;
}): Float32Array {
  if (from === to) return samples;
  const ratio = to / from;
  const cutoff = Math.min(1, ratio) * 0.95;
  const length = Math.floor(samples.length * ratio);
  const out = new Float32Array(length);
  const reach = HALF_WIDTH / cutoff;
  for (let i = 0; i < length; i++) {
    const center = i / ratio;
    let sum = 0;
    for (
      let k = Math.ceil(center - reach);
      k <= Math.floor(center + reach);
      k++
    ) {
      if (k < 0 || k >= samples.length) continue;
      const distance = center - k;
      const t = distance * cutoff;
      const sinc = t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
      const window = 0.5 + 0.5 * Math.cos((Math.PI * distance) / reach);
      sum += samples[k]! * sinc * window * cutoff;
    }
    out[i] = sum;
  }
  return out;
}

/** Float [-1, 1] to 16-bit PCM with clipping. */
export function floatToPcm16({
  samples,
}: {
  samples: Float32Array;
}): Int16Array {
  const out = new Int16Array(samples.length);
  for (const [i, sample] of samples.entries()) {
    out[i] = Math.max(-32_768, Math.min(32_767, Math.round(sample * 32_767)));
  }
  return out;
}

/** Drop leading and trailing silence (below `threshold`), keeping `padMs` of it. */
export function trimSilence({
  samples,
  sampleRate,
  threshold = 0.01,
  padMs = 30,
}: {
  samples: Float32Array;
  sampleRate: number;
  threshold?: number;
  padMs?: number;
}): Float32Array {
  let start = 0;
  let end = samples.length;
  while (start < end && Math.abs(samples[start]!) < threshold) start++;
  while (end > start && Math.abs(samples[end - 1]!) < threshold) end--;
  if (start >= end)
    return samples.subarray(
      0,
      Math.min(samples.length, Math.round(sampleRate * 0.05)),
    );
  const pad = Math.round((sampleRate * padMs) / 1000);
  return samples.subarray(
    Math.max(0, start - pad),
    Math.min(samples.length, end + pad),
  );
}
