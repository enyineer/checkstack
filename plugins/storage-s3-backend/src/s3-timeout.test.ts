import { describe, expect, it } from "bun:test";
import { egressErrorText } from "@checkstack/common";
import { createS3Client, type S3Fetch } from "./s3-client";

/** A server that accepts the request and never answers. */
const silent: S3Fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
  });

describe("S3 requests", () => {
  it("fail when the endpoint does not answer", async () => {
    const client = createS3Client({
      endpoint: "https://s3.example.com",
      region: "us-east-1",
      bucket: "b",
      forcePathStyle: true,
      accessKeyId: "a",
      secretAccessKey: "s",
      trustCheckstackCertificates: false,
      fetchImpl: silent,
      timeoutMs: 20,
    });
    await expect(client.head({ key: "k" })).rejects.toThrow("in time");
    await expect(client.get({ key: "k" })).rejects.toThrow("in time");
    await expect(
      client.putObject({
        key: "k",
        body: new Uint8Array(1),
        contentType: "text/plain",
      }),
    ).rejects.toThrow("in time");
  });

  it("says to turn on path-style addressing when the bucket's own host name does not exist", async () => {
    const client = (forcePathStyle: boolean) =>
      createS3Client({
        endpoint: "http://s3-storage:8333",
        region: "us-east-1",
        bucket: "checkstack",
        forcePathStyle,
        accessKeyId: "a",
        secretAccessKey: "s",
        trustCheckstackCertificates: false,
        fetchImpl: () =>
          Promise.reject(
            Object.assign(new Error("getaddrinfo ENOTFOUND"), {
              code: "ENOTFOUND",
            }),
          ),
      });
    const advice = await client(false)
      .head({ key: "k" })
      .catch((error: unknown) => egressErrorText({ error }));
    expect(advice).toContain('"checkstack.s3-storage"');
    expect(advice).toContain('Turn on "Path-style addressing"');
    // With it on, the host name itself is wrong: no misleading advice.
    await expect(client(true).head({ key: "k" })).rejects.toThrow("ENOTFOUND");
  });

  const options = {
    endpoint: "https://s3.example.com",
    region: "us-east-1",
    bucket: "b",
    forcePathStyle: true,
    accessKeyId: "a",
    secretAccessKey: "s",
    trustCheckstackCertificates: false,
  };

  it("fail when the answer starts but never ends", async () => {
    const client = createS3Client({
      ...options,
      timeoutMs: 20,
      fetchImpl: async (_input, init) =>
        new Response(
          new ReadableStream({
            start(controller) {
              init.signal?.addEventListener("abort", () =>
                controller.error(init.signal?.reason),
              );
            },
          }),
        ),
    });
    await expect(
      client.createMultipartUpload({ key: "k", contentType: "text/plain" }),
    ).rejects.toThrow("in time");
  });

  it("let go of an uploaded part as soon as it is stored", async () => {
    const client = createS3Client({
      ...options,
      fetchImpl: async () => new Response("", { headers: { etag: "e" } }),
    });
    const live = () => {
      Bun.gc(true);
      return process.memoryUsage().heapUsed;
    };
    const partSize = 8 * 1024 * 1024;
    const before = live();
    for (let partNumber = 1; partNumber <= 12; partNumber += 1) {
      await client.uploadPart({
        key: "k",
        uploadId: "u",
        partNumber,
        body: new Uint8Array(partSize),
      });
    }
    expect(live() - before).toBeLessThan(4 * partSize);
  });
});
