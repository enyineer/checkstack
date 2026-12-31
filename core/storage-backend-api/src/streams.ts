import { createHash, type Hash } from "node:crypto";
import { StorageIntegrityError, StorageObjectTooLargeError } from "./errors";

/**
 * Stream helpers every adapter and feature shares. Objects are never buffered
 * whole: bytes flow through these with the memory of one chunk.
 */

/** Lower-case hex SHA-256 of a byte array (for small, already-in-memory data). */
export function sha256Hex({ bytes }: { bytes: Uint8Array }): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** A readable stream over one in-memory buffer. */
export function bytesToStream({
  bytes,
  chunkSize = 256 * 1024,
}: {
  bytes: Uint8Array;
  chunkSize?: number;
}): ReadableStream<Uint8Array> {
  let offset = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.byteLength) {
        controller.close();
        return;
      }
      const end = Math.min(offset + chunkSize, bytes.byteLength);
      controller.enqueue(bytes.subarray(offset, end));
      offset = end;
    },
  });
}

/**
 * Collect a stream into one array. For SMALL objects only: it fails with
 * {@link StorageObjectTooLargeError} past `maxBytes` instead of growing without
 * bound, so a caller states the largest object it is willing to hold in memory.
 */
export async function streamToBytes({
  stream,
  maxBytes,
}: {
  stream: ReadableStream<Uint8Array>;
  maxBytes: number;
}): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = stream.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new StorageObjectTooLargeError({
          size: total,
          maxObjectBytes: maxBytes,
          adapterName: "in-memory read",
        });
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Running SHA-256 + size of a stream that is being written somewhere. An
 * adapter feeds every chunk to {@link Sha256Accumulator.update}, and calls
 * {@link Sha256Accumulator.assertMatches} BEFORE it makes the object visible
 * (rename the temp file, complete the multipart upload, commit). A mismatch
 * throws {@link StorageIntegrityError} and the adapter discards what it wrote.
 */
export class Sha256Accumulator {
  private readonly hash: Hash = createHash("sha256");
  private bytes = 0;

  constructor(
    private readonly expected: { sha256: string; size: number; label?: string },
  ) {}

  /** Bytes seen so far. */
  get size(): number {
    return this.bytes;
  }

  /**
   * Add a chunk. Throws as soon as the stream is longer than declared, so a
   * runaway or hostile stream is cut off without writing the rest.
   */
  update({ chunk }: { chunk: Uint8Array }): void {
    this.bytes += chunk.byteLength;
    if (this.bytes > this.expected.size) {
      throw new StorageIntegrityError({
        message: `${this.what()} is longer than the declared ${this.expected.size} bytes.`,
      });
    }
    this.hash.update(chunk);
  }

  /** Throw unless exactly the declared bytes with the declared SHA-256 were seen. */
  assertMatches(): void {
    if (this.bytes !== this.expected.size) {
      throw new StorageIntegrityError({
        message: `${this.what()} has ${this.bytes} bytes, expected ${this.expected.size}.`,
      });
    }
    const actual = this.hash.digest("hex");
    if (actual !== this.expected.sha256) {
      throw new StorageIntegrityError({
        message: `${this.what()} has SHA-256 ${actual}, expected ${this.expected.sha256}.`,
      });
    }
  }

  private what(): string {
    return this.expected.label ?? "The stored object";
  }
}

/**
 * Wrap a stream so it fails with {@link StorageIntegrityError} (at its end)
 * unless it carries exactly the declared bytes. For consumers that stream an
 * object out of storage and want it verified on the way, with no buffering.
 */
export function verifySha256Stream({
  stream,
  sha256,
  size,
  label,
}: {
  stream: ReadableStream<Uint8Array>;
  sha256: string;
  size: number;
  label?: string;
}): ReadableStream<Uint8Array> {
  const accumulator = new Sha256Accumulator({
    sha256,
    size,
    ...(label === undefined ? {} : { label }),
  });
  return stream.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        accumulator.update({ chunk });
        controller.enqueue(chunk);
      },
      flush() {
        accumulator.assertMatches();
      },
    }),
  );
}

/** Whether `value` is an async-iterable-or-stream body an adapter can read. */
export function isReadableStream(
  value: unknown,
): value is ReadableStream<Uint8Array> {
  return (
    typeof ReadableStream !== "undefined" && value instanceof ReadableStream
  );
}
