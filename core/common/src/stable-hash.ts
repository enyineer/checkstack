/**
 * A short fingerprint of a text (FNV-1a, 32 bit, 8 hex digits): the same on
 * every server, in every browser and in every version, so it may be stored.
 * Not for secrets, and not where two texts must never share a value.
 */
export function stableHash({ text }: { text: string }): string {
  let hash = 0x81_1C_9D_C5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.codePointAt(index) ?? 0;
    hash = Math.imul(hash, 0x01_00_01_93);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
