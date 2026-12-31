import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import {
  StorageIntegrityError,
  bytesToStream,
  sha256Hex,
  streamToBytes,
} from "@checkstack/storage-backend-api";
import { createS3Backend, normalizePrefix, objectKey } from "./s3-backend";
import { createS3Client } from "./s3-client";
import { startFakeS3, type FakeS3 } from "./test-support/fake-s3";

let fake: FakeS3;
beforeAll(() => {
  fake = startFakeS3({ bucket: "bkt" });
});
afterAll(() => fake.stop());

const backendFor = ({
  partBytes,
  prefix = "",
}: { partBytes?: number; prefix?: string } = {}) =>
  createS3Backend({
    client: createS3Client({
      endpoint: fake.url,
      region: "us-east-1",
      bucket: "bkt",
      forcePathStyle: true,
      accessKeyId: "AK",
      secretAccessKey: "SK",
    }),
    prefix: normalizePrefix({ prefix }),
    ...(partBytes ? { partBytes } : {}),
  });

const sample = (size: number) => {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) bytes[i] = (i * 7 + 3) % 256;
  return { bytes, sha256: sha256Hex({ bytes }), size };
};

describe("s3 backend against a fake S3", () => {
  it("stores a small object with ONE request and reads it back", async () => {
    const before = fake.log.length;
    const backend = backendFor();
    const data = sample(1000);
    await backend.put({
      namespace: "models",
      sha256: data.sha256,
      size: data.size,
      contentType: "application/zip",
      body: bytesToStream({ bytes: data.bytes }),
    });
    const puts = fake.log
      .slice(before)
      .filter((entry) => entry.method === "PUT");
    expect(puts).toHaveLength(1);
    const read = await backend.get({
      namespace: "models",
      sha256: data.sha256,
    });
    expect(
      sha256Hex({
        bytes: await streamToBytes({ stream: read!.stream, maxBytes: 5000 }),
      }),
    ).toBe(data.sha256);
    expect(
      await backend.head({ namespace: "models", sha256: data.sha256 }),
    ).toMatchObject({ size: 1000 });
  });

  it("streams a larger object as a multipart upload and completes it", async () => {
    const backend = backendFor({ partBytes: 1024 });
    const data = sample(1024 * 3 + 100);
    await backend.put({
      namespace: "models",
      sha256: data.sha256,
      size: data.size,
      contentType: "x/y",
      // Small chunks that do not align with the part size.
      body: bytesToStream({ bytes: data.bytes, chunkSize: 333 }),
    });
    const stored = fake.objects.get(
      objectKey({ prefix: "", namespace: "models", sha256: data.sha256 }),
    );
    expect(sha256Hex({ bytes: stored! })).toBe(data.sha256);
    expect(fake.openUploads.size).toBe(0);
  });

  it("aborts the multipart upload and keeps NOTHING when the SHA-256 is wrong", async () => {
    const backend = backendFor({ partBytes: 1024 });
    const data = sample(1024 * 3 + 5);
    const wrong = "c".repeat(64);
    await expect(
      backend.put({
        namespace: "models",
        sha256: wrong,
        size: data.size,
        contentType: "x/y",
        body: bytesToStream({ bytes: data.bytes }),
      }),
    ).rejects.toBeInstanceOf(StorageIntegrityError);
    expect(fake.openUploads.size).toBe(0);
    expect(
      fake.objects.has(
        objectKey({ prefix: "", namespace: "models", sha256: wrong }),
      ),
    ).toBe(false);
  });

  it("stores nothing for a small object with a wrong SHA-256", async () => {
    const backend = backendFor();
    const data = sample(50);
    await expect(
      backend.put({
        namespace: "models",
        sha256: "d".repeat(64),
        size: data.size,
        contentType: "x/y",
        body: bytesToStream({ bytes: data.bytes }),
      }),
    ).rejects.toBeInstanceOf(StorageIntegrityError);
    expect(
      fake.objects.has(
        objectKey({ prefix: "", namespace: "models", sha256: "d".repeat(64) }),
      ),
    ).toBe(false);
  });

  it("reads a range, reports a missing object and deletes idempotently", async () => {
    const backend = backendFor();
    const data = sample(100);
    await backend.put({
      namespace: "ranges",
      sha256: data.sha256,
      size: data.size,
      contentType: "x/y",
      body: bytesToStream({ bytes: data.bytes }),
    });
    const part = await backend.get({
      namespace: "ranges",
      sha256: data.sha256,
      range: { start: 10, endInclusive: 19 },
    });
    expect(
      await streamToBytes({ stream: part!.stream, maxBytes: 100 }),
    ).toEqual(data.bytes.subarray(10, 20));
    expect(part!.size).toBe(100);
    expect(
      await backend.get({ namespace: "ranges", sha256: "e".repeat(64) }),
    ).toBeUndefined();
    await backend.delete({ namespace: "ranges", sha256: data.sha256 });
    await backend.delete({ namespace: "ranges", sha256: data.sha256 });
    expect(
      await backend.head({ namespace: "ranges", sha256: data.sha256 }),
    ).toBeUndefined();
  });

  it("applies the configured prefix and lists a namespace page by page", async () => {
    const backend = backendFor({ prefix: "team/checkstack" });
    const items = [1, 2, 3, 4, 5].map((n) => sample(n * 10));
    for (const data of items) {
      await backend.put({
        namespace: "paged",
        sha256: data.sha256,
        size: data.size,
        contentType: "x/y",
        body: bytesToStream({ bytes: data.bytes }),
      });
    }
    expect(
      [...fake.objects.keys()].some((key) =>
        key.startsWith("team/checkstack/paged/"),
      ),
    ).toBe(true);
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await backend.list({
        namespace: "paged",
        limit: 2,
        ...(cursor ? { cursor } : {}),
      });
      seen.push(...page.items.map((item) => item.sha256));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen.toSorted()).toEqual(items.map((d) => d.sha256).toSorted());
  });

  it("normalizes prefixes", () => {
    expect(normalizePrefix({ prefix: "/a/b/" })).toBe("a/b/");
    expect(normalizePrefix({ prefix: undefined })).toBe("");
  });
});

it("does not build an AWS address from something that is no region", () => {
  const options = {
    bucket: "bkt",
    forcePathStyle: true,
    accessKeyId: "a",
    secretAccessKey: "b",
  };
  for (const region of ["x@other.test/", "x.other.test#", "a/b"]) {
    expect(() => createS3Client({ ...options, region })).toThrow(/AWS region/);
  }
  expect(() => createS3Client({ ...options, region: "eu-west-1" })).not.toThrow();
  // With an endpoint the region is only a label.
  expect(() =>
    createS3Client({ ...options, region: "my region", endpoint: "https://minio.test" }),
  ).not.toThrow();
});
