/**
 * G.711 companding (ITU-T G.711): u-law (PCMU, RTP payload type 0) and A-law
 * (PCMA, payload type 8). Pure functions over 16-bit linear PCM.
 */

const ULAW_BIAS = 0x84;
const ULAW_CLIP = 32_635;

/** Encode one 16-bit linear sample as a u-law byte. */
export function linearToUlaw({ sample }: { sample: number }): number {
  let value = sample;
  const sign = value < 0 ? 0x80 : 0;
  if (value < 0) value = -value;
  if (value > ULAW_CLIP) value = ULAW_CLIP;
  value += ULAW_BIAS;
  let exponent = 7;
  for (let mask = 0x40_00; (value & mask) === 0 && exponent > 0; mask >>= 1) {
    exponent--;
  }
  const mantissa = (value >> (exponent + 3)) & 0x0F;
  return ~(sign | (exponent << 4) | mantissa) & 0xFF;
}

/** Decode one u-law byte to a 16-bit linear sample. */
export function ulawToLinear({ byte }: { byte: number }): number {
  const complement = ~byte & 0xFF;
  const sign = complement & 0x80;
  const exponent = (complement >> 4) & 0x07;
  const mantissa = complement & 0x0F;
  const magnitude = (((mantissa << 3) + ULAW_BIAS) << exponent) - ULAW_BIAS;
  return sign ? 0 - magnitude : magnitude;
}

const ALAW_SEGMENT_END = [
  0x1F, 0x3F, 0x7F, 0xFF, 0x1_FF, 0x3_FF, 0x7_FF, 0xF_FF,
];

/** Encode one 16-bit linear sample as an A-law byte. */
export function linearToAlaw({ sample }: { sample: number }): number {
  let value = sample >> 3;
  let mask: number;
  if (value >= 0) {
    mask = 0xD5;
  } else {
    mask = 0x55;
    value = -value - 1;
  }
  let segment = 0;
  while (segment < 8 && value > ALAW_SEGMENT_END[segment]) segment++;
  if (segment >= 8) return 0x7F ^ mask;
  const mantissa =
    segment < 2 ? (value >> 1) & 0x0F : (value >> segment) & 0x0F;
  return ((segment << 4) | mantissa) ^ mask;
}

/** Decode one A-law byte to a 16-bit linear sample. */
export function alawToLinear({ byte }: { byte: number }): number {
  const value = byte ^ 0x55;
  const segment = (value >> 4) & 0x07;
  let magnitude = (value & 0x0F) << 4;
  magnitude =
    segment === 0 ? magnitude + 8 : (magnitude + 0x1_08) << (segment - 1);
  return value & 0x80 ? magnitude : -magnitude;
}

export type G711Law = "ulaw" | "alaw";

/** Encode little-endian 16-bit mono PCM into G.711 bytes. */
export function encodePcm16({
  pcm,
  law,
}: {
  pcm: Uint8Array;
  law: G711Law;
}): Uint8Array {
  const view = new DataView(
    pcm.buffer,
    pcm.byteOffset,
    pcm.byteLength - (pcm.byteLength % 2),
  );
  const out = new Uint8Array(view.byteLength / 2);
  for (let index = 0; index < out.length; index++) {
    const sample = view.getInt16(index * 2, true);
    out[index] =
      law === "ulaw" ? linearToUlaw({ sample }) : linearToAlaw({ sample });
  }
  return out;
}

/** Decode G.711 bytes into 16-bit linear samples. */
export function decodeToLinear({
  data,
  law,
}: {
  data: Uint8Array;
  law: G711Law;
}): Int16Array {
  const out = new Int16Array(data.length);
  for (const [index, datum] of data.entries()) {
    out[index] =
      law === "ulaw"
        ? ulawToLinear({ byte: datum })
        : alawToLinear({ byte: datum });
  }
  return out;
}

/** The G.711 byte that decodes closest to silence. */
export function silenceByte({ law }: { law: G711Law }): number {
  return law === "ulaw" ? 0xFF : 0xD5;
}
