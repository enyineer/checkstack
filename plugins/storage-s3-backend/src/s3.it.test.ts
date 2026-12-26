/**
 * The S3 adapter against a REAL S3 server (MinIO from `docker-compose-it.yml`,
 * `bun run it:up`): real SigV4, real multipart upload and abort, real ranges,
 * bounded memory on a large generated stream, and wrong credentials.
 *
 * `CHECKSTACK_IT=1 CHECKSTACK_IT_PROTOCOLS=1 bun test plugins/storage-s3-backend`
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "bun:test";
import { describeItService, itServices } from "@checkstack/test-utils-backend";
import {
  StorageIntegrityError,
  bytesToStream,
  sha256Hex,
  streamToBytes,
} from "@checkstack/storage-backend-api";
import { s3StorageAdapter } from "./index";

const minio = itServices.minio;
const config = (overrides: Record<string, unknown> = {}) => ({
  endpoint: minio.url,
  region: minio.region,
  bucket: minio.bucket,
  prefix: `it-${crypto.randomUUID().slice(0, 8)}`,
  forcePathStyle: true,
  accessKeyId: minio.accessKeyId,
  secretAccessKey: minio.secretAccessKey,
  ...overrides,
});
const connect = async (overrides?: Record<string, unknown>) =>
  s3StorageAdapter.connect({ config: config(overrides) });

const sample = (size: number) => {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) bytes[i] = (i * 131 + 17) % 256;
  return { bytes, sha256: sha256Hex({ bytes }), size };
};

describeItService("minio", "minio", () => {
  it("round-trips a small object, a range and a delete", async () => {
    const backend = await connect();
    const data = sample(10_000);
    await backend.put({
      namespace: "it-small",
      sha256: data.sha256,
      size: data.size,
      contentType: "application/zip",
      body: bytesToStream({ bytes: data.bytes }),
    });
    expect(
      await backend.head({ namespace: "it-small", sha256: data.sha256 }),
    ).toMatchObject({
      size: 10_000,
      contentType: "application/zip",
    });
    const whole = await backend.get({
      namespace: "it-small",
      sha256: data.sha256,
    });
    expect(
      sha256Hex({
        bytes: await streamToBytes({ stream: whole!.stream, maxBytes: 20_000 }),
      }),
    ).toBe(data.sha256);
    const range = await backend.get({
      namespace: "it-small",
      sha256: data.sha256,
      range: { start: 100, endInclusive: 199 },
    });
    expect(
      await streamToBytes({ stream: range!.stream, maxBytes: 1000 }),
    ).toEqual(data.bytes.subarray(100, 200));
    await backend.delete({ namespace: "it-small", sha256: data.sha256 });
    expect(
      await backend.head({ namespace: "it-small", sha256: data.sha256 }),
    ).toBeUndefined();
  });

  it("uploads a 40 MB object in parts and every byte survives", async () => {
    const backend = await connect();
    const data = sample(40 * 1024 * 1024 + 123);
    await backend.put({
      namespace: "it-multipart",
      sha256: data.sha256,
      size: data.size,
      contentType: "application/octet-stream",
      body: bytesToStream({ bytes: data.bytes, chunkSize: 1_000_003 }),
    });
    const read = await backend.get({
      namespace: "it-multipart",
      sha256: data.sha256,
    });
    expect(read!.size).toBe(data.size);
    const hash = createHash("sha256");
    const reader = read!.stream.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      hash.update(value);
    }
    expect(hash.digest("hex")).toBe(data.sha256);
  }, 120_000);

  it("keeps nothing visible when a multipart upload does not match its SHA-256", async () => {
    const backend = await connect();
    const data = sample(36 * 1024 * 1024);
    const wrong = "9".repeat(64);
    await expect(
      backend.put({
        namespace: "it-bad",
        sha256: wrong,
        size: data.size,
        contentType: "application/octet-stream",
        body: bytesToStream({ bytes: data.bytes }),
      }),
    ).rejects.toBeInstanceOf(StorageIntegrityError);
    expect(
      await backend.head({ namespace: "it-bad", sha256: wrong }),
    ).toBeUndefined();
  }, 120_000);

  it("streams a 300 MB object generated on the fly in bounded memory", async () => {
    const backend = await connect();
    const chunk = new Uint8Array(1024 * 1024).fill(9);
    const chunks = 300;
    const size = chunk.byteLength * chunks;
    const hash = createHash("sha256");
    for (let i = 0; i < chunks; i += 1) hash.update(chunk);
    const digest = hash.digest("hex");
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent === chunks) {
          controller.close();
          return;
        }
        sent += 1;
        controller.enqueue(chunk);
      },
    });
    // LIVE memory, sampled after a full collection: RSS also counts finished
    // parts the collector has not reclaimed yet, which made this flaky in CI
    // (a streaming upload read as ~270 MB). Retained buffers still count, so an
    // implementation that holds the whole object fails.
    const live = () => {
      Bun.gc(true);
      return process.memoryUsage().heapUsed;
    };
    const before = live();
    let peak = before;
    const sampler = setInterval(() => {
      peak = Math.max(peak, live());
    }, 50);
    await backend.put({
      namespace: "it-big",
      sha256: digest,
      size,
      contentType: "application/octet-stream",
      body,
    });
    clearInterval(sampler);
    expect(
      (await backend.head({ namespace: "it-big", sha256: digest }))?.size,
    ).toBe(size);
    expect(peak - before).toBeLessThan(160 * 1024 * 1024);
    await backend.delete({ namespace: "it-big", sha256: digest });
  }, 180_000);

  it("lists the objects of a namespace", async () => {
    const backend = await connect();
    const items = [sample(11), sample(22), sample(33)];
    for (const data of items) {
      await backend.put({
        namespace: "it-list",
        sha256: data.sha256,
        size: data.size,
        contentType: "x/y",
        body: bytesToStream({ bytes: data.bytes }),
      });
    }
    const page = await backend.list({ namespace: "it-list" });
    expect(page.items.map((i) => i.sha256).toSorted()).toEqual(
      items.map((d) => d.sha256).toSorted(),
    );
  });

  it("rejects wrong credentials with the service's own error", async () => {
    const backend = await connect({ secretAccessKey: "definitely-wrong" });
    await expect(
      backend.head({ namespace: "it-small", sha256: "a".repeat(64) }),
    ).rejects.toThrow(/403|SignatureDoesNotMatch|Forbidden|HeadFailed/);
  });
});
