/** A sine tone as 8 kHz 16-bit little-endian mono PCM (test calls, tests). */
export function tonePcm({
  ms,
  hz = 440,
  amplitude = 12_000,
}: {
  ms: number;
  hz?: number;
  amplitude?: number;
}): Uint8Array {
  const samples = new Int16Array(Math.round((ms * 8000) / 1000));
  for (let index = 0; index < samples.length; index++) {
    samples[index] = Math.round(
      amplitude * Math.sin((2 * Math.PI * hz * index) / 8000),
    );
  }
  return new Uint8Array(samples.buffer);
}
