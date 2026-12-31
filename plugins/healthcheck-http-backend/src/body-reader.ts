/**
 * Memory cap for a response body read by the HTTP probe. The probe keeps at
 * most this many bytes in memory (enough for JSONPath rules on any realistic
 * health endpoint); the rest is drained and counted, so `byteLength` stays
 * exact. The stored capture is cut further, to 64 KiB, by the core.
 */
export const HTTP_BODY_MEMORY_CAP_BYTES = 5 * 1024 * 1024;

import { createHash } from "node:crypto";

export interface CappedBody {
  /** The body text, decoded from at most `limit` bytes. */
  text: string;
  /** Real size of the body in bytes, past the cap included. */
  byteLength: number;
  /** True when bytes past the cap were dropped. */
  truncated: boolean;
  /** SHA-256 (hex) of every byte of the body, past the cap included. */
  sha256: string;
}

/**
 * Read a response body without holding more than `limit` bytes. Bytes past
 * the cap are read and discarded (so the exact size is known) but never kept.
 * The caller's abort signal / timeout bounds the drain.
 */
export async function readBodyCapped({
  response,
  limit = HTTP_BODY_MEMORY_CAP_BYTES,
}: {
  response: Response;
  limit?: number;
}): Promise<CappedBody> {
  const hash = createHash("sha256");
  if (!response.body) {
    return {
      text: "",
      byteLength: 0,
      truncated: false,
      sha256: hash.digest("hex"),
    };
  }
  const reader = response.body.getReader();
  const kept: Uint8Array[] = [];
  let keptBytes = 0;
  let byteLength = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    byteLength += value.byteLength;
    hash.update(value);
    if (keptBytes < limit) {
      const room = limit - keptBytes;
      const slice = value.byteLength <= room ? value : value.subarray(0, room);
      kept.push(slice);
      keptBytes += slice.byteLength;
    }
  }
  const buffer = new Uint8Array(keptBytes);
  let offset = 0;
  for (const chunk of kept) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const truncated = byteLength > keptBytes;
  // A cut inside a multi-byte character decodes as U+FFFD at the end only.
  const text = new TextDecoder("utf-8", { fatal: false }).decode(buffer);
  return { text, byteLength, truncated, sha256: hash.digest("hex") };
}
