/**
 * A small in-process S3 (path-style) for unit tests: PUT, HEAD, ranged GET,
 * DELETE, ListObjectsV2 and multipart upload with abort. It records what was
 * requested so tests can assert the adapter's behaviour (multipart used,
 * upload aborted, nothing visible after a failed write). Real S3 behaviour is
 * covered against MinIO in `s3.it.test.ts`.
 */
export interface FakeS3 {
  url: string;
  objects: Map<string, Uint8Array>;
  /** Multipart uploads started and not yet completed or aborted. */
  openUploads: Map<string, Map<number, Uint8Array>>;
  log: { method: string; path: string; query: string }[];
  stop(): void;
}

export function startFakeS3({ bucket }: { bucket: string }): FakeS3 {
  const objects = new Map<string, Uint8Array>();
  const openUploads = new Map<string, Map<number, Uint8Array>>();
  const log: FakeS3["log"] = [];
  let uploadCounter = 0;

  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      log.push({
        method: request.method,
        path: url.pathname,
        query: url.search,
      });
      if (
        !request.headers.get("authorization")?.startsWith("AWS4-HMAC-SHA256 ")
      ) {
        return new Response(
          "<Error><Code>AccessDenied</Code><Message>no signature</Message></Error>",
          { status: 403 },
        );
      }
      const prefix = `/${bucket}`;
      if (!url.pathname.startsWith(prefix))
        return new Response("no bucket", { status: 404 });
      const key = decodeURIComponent(url.pathname.slice(prefix.length + 1));
      const body = new Uint8Array(await request.arrayBuffer());
      const uploadId = url.searchParams.get("uploadId");

      if (request.method === "GET" && key === "") {
        const wanted = url.searchParams.get("prefix") ?? "";
        const max = Number(url.searchParams.get("max-keys") ?? 1000);
        const start = url.searchParams.get("continuation-token") ?? "";
        const keys = [...objects.keys()]
          .filter((k) => k.startsWith(wanted))
          .toSorted()
          .filter((k) => k > start);
        const page = keys.slice(0, max);
        const truncated = keys.length > max;
        return new Response(
          `<ListBucketResult><IsTruncated>${truncated}</IsTruncated>${
            truncated
              ? `<NextContinuationToken>${page.at(-1)}</NextContinuationToken>`
              : ""
          }${page.map((k) => `<Contents><Key>${k}</Key><Size>${objects.get(k)?.byteLength}</Size></Contents>`).join("")}</ListBucketResult>`,
        );
      }
      if (request.method === "POST" && url.searchParams.has("uploads")) {
        uploadCounter += 1;
        const id = `upload-${uploadCounter}`;
        openUploads.set(id, new Map());
        return new Response(
          `<InitiateMultipartUploadResult><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`,
        );
      }
      if (request.method === "PUT" && uploadId) {
        const parts = openUploads.get(uploadId);
        if (!parts)
          return new Response(
            "<Error><Code>NoSuchUpload</Code><Message>x</Message></Error>",
            { status: 404 },
          );
        const partNumber = Number(url.searchParams.get("partNumber"));
        parts.set(partNumber, body);
        return new Response(null, {
          headers: { etag: `"etag-${partNumber}"` },
        });
      }
      if (request.method === "POST" && uploadId) {
        const parts = openUploads.get(uploadId);
        if (!parts)
          return new Response(
            "<Error><Code>NoSuchUpload</Code><Message>x</Message></Error>",
            { status: 404 },
          );
        const ordered = [...parts.entries()]
          .toSorted(([a], [b]) => a - b)
          .map(([, v]) => v);
        objects.set(key, new Uint8Array(Buffer.concat(ordered)));
        openUploads.delete(uploadId);
        return new Response("<CompleteMultipartUploadResult/>");
      }
      if (request.method === "DELETE" && uploadId) {
        openUploads.delete(uploadId);
        return new Response(null, { status: 204 });
      }
      if (request.method === "PUT") {
        objects.set(key, body);
        return new Response(null);
      }
      if (request.method === "HEAD") {
        const found = objects.get(key);
        return found
          ? new Response(null, {
              headers: {
                "content-length": String(found.byteLength),
                "content-type": "application/octet-stream",
              },
            })
          : new Response(null, { status: 404 });
      }
      if (request.method === "GET") {
        const found = objects.get(key);
        if (!found)
          return new Response(
            "<Error><Code>NoSuchKey</Code><Message>missing</Message></Error>",
            { status: 404 },
          );
        const range = /bytes=(\d+)-(\d*)/.exec(
          request.headers.get("range") ?? "",
        );
        if (range) {
          const start = Number(range[1]);
          const end = range[2] ? Number(range[2]) : found.byteLength - 1;
          return new Response(
            found.subarray(start, end + 1) as Uint8Array<ArrayBuffer>,
            {
              status: 206,
              headers: {
                "content-range": `bytes ${start}-${end}/${found.byteLength}`,
              },
            },
          );
        }
        return new Response(found as Uint8Array<ArrayBuffer>);
      }
      if (request.method === "DELETE") {
        objects.delete(key);
        return new Response(null, { status: 204 });
      }
      return new Response("unsupported", { status: 405 });
    },
  });

  return {
    url: `http://127.0.0.1:${server.port}`,
    objects,
    openUploads,
    log,
    stop: () => void server.stop(true),
  };
}
