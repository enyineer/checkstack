import { decodeToLinear, type G711Law } from "../rtp/g711";

export { tonePcm } from "../rtp/tone";

/** Root-mean-square level of G.711 audio, 0 for silence. */
export function rmsOfG711({
  data,
  law,
}: {
  data: Uint8Array;
  law: G711Law;
}): number {
  const linear = decodeToLinear({ data, law });
  if (linear.length === 0) return 0;
  let sum = 0;
  for (const sample of linear) sum += sample * sample;
  return Math.sqrt(sum / linear.length);
}
