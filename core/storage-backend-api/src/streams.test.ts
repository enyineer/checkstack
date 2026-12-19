import { describe, expect, it } from "bun:test";
import {
  Sha256Accumulator,
  StorageIntegrityError,
  StorageObjectTooLargeError,
  bytesToStream,
  sha256Hex,
  streamToBytes,
  verifySha256Stream,
} from "./index";

const text = new TextEncoder().encode("hello storage");

async function drain({ stream }: { stream: ReadableStream<Uint8Array> }) {
  let total = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return total;
    total += value.byteLength;
  }
}

describe("streams", () => {
  it("round-trips bytes through a stream", async () => {
    const out = await streamToBytes({
      stream: bytesToStream({ bytes: text, chunkSize: 3 }),
      maxBytes: 1000,
    });
    expect(new TextDecoder().decode(out)).toBe("hello storage");
  });

  it("refuses to buffer past maxBytes", async () => {
    await expect(
      streamToBytes({
        stream: bytesToStream({ bytes: new Uint8Array(100), chunkSize: 10 }),
        maxBytes: 50,
      }),
    ).rejects.toBeInstanceOf(StorageObjectTooLargeError);
  });

  it("accepts exactly the declared bytes", () => {
    const acc = new Sha256Accumulator({
      sha256: sha256Hex({ bytes: text }),
      size: text.byteLength,
    });
    acc.update({ chunk: text });
    expect(() => acc.assertMatches()).not.toThrow();
  });

  it("rejects a wrong hash, a short body and a long body", () => {
    const wrong = new Sha256Accumulator({
      sha256: "0".repeat(64),
      size: text.byteLength,
    });
    wrong.update({ chunk: text });
    expect(() => wrong.assertMatches()).toThrow(StorageIntegrityError);

    const short = new Sha256Accumulator({
      sha256: sha256Hex({ bytes: text }),
      size: text.byteLength + 5,
    });
    short.update({ chunk: text });
    expect(() => short.assertMatches()).toThrow(StorageIntegrityError);

    const long = new Sha256Accumulator({
      sha256: sha256Hex({ bytes: text }),
      size: 3,
    });
    expect(() => long.update({ chunk: text })).toThrow(StorageIntegrityError);
  });

  it("fails a verified stream at its end when the hash differs", async () => {
    const stream = verifySha256Stream({
      stream: bytesToStream({ bytes: text }),
      sha256: "f".repeat(64),
      size: text.byteLength,
    });
    await expect(drain({ stream })).rejects.toBeInstanceOf(
      StorageIntegrityError,
    );
  });

  it("verifies a large stream generated on the fly in bounded memory", async () => {
    // 600 MB of generated data, never held whole: hash it once to learn the
    // expected digest, then stream it again through the verifier.
    const chunk = new Uint8Array(1024 * 1024).fill(7);
    const chunks = 600;
    const generate = () => {
      let sent = 0;
      return new ReadableStream<Uint8Array>({
        pull(controller) {
          if (sent === chunks) {
            controller.close();
            return;
          }
          sent += 1;
          controller.enqueue(chunk);
        },
      });
    };
    const size = chunk.byteLength * chunks;
    const reference = new Sha256Accumulator({ sha256: "0".repeat(64), size });
    const digestOf = await (async () => {
      const { createHash } = await import("node:crypto");
      const hash = createHash("sha256");
      const reader = generate().getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        hash.update(value);
      }
      return hash.digest("hex");
    })();
    void reference;

    Bun.gc(true);
    const before = process.memoryUsage().rss;
    const total = await drain({
      stream: verifySha256Stream({
        stream: generate(),
        sha256: digestOf,
        size,
      }),
    });
    Bun.gc(true);
    const growth = process.memoryUsage().rss - before;
    expect(total).toBe(size);
    expect(growth).toBeLessThan(120 * 1024 * 1024);
  });
});
