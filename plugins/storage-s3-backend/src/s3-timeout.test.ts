import { describe, expect, it } from "bun:test";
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
});
