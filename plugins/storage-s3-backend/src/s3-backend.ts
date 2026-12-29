import {
  Sha256Accumulator,
  type StorageBackend,
} from "@checkstack/storage-backend-api";
import type { S3Client } from "./s3-client";

/** Size of one multipart part (S3 needs at least 5 MiB except for the last). */
export const DEFAULT_PART_BYTES = 16 * 1024 * 1024;

const SHA256 = /^[0-9a-f]{64}$/;
const NAMESPACE = /^[a-z][a-z0-9-]{0,62}$/;

/** Object key: `<prefix><namespace>/<ab>/<sha256>`. */
export function objectKey({
  prefix,
  namespace,
  sha256,
}: {
  prefix: string;
  namespace: string;
  sha256: string;
}): string {
  if (!NAMESPACE.test(namespace))
    throw new Error(`Invalid storage namespace "${namespace}".`);
  if (!SHA256.test(sha256)) throw new Error("Invalid SHA-256.");
  return `${prefix}${namespace}/${sha256.slice(0, 2)}/${sha256}`;
}

/** `value` without leading and trailing slashes (a loop, not a regex: no backtracking). */
export function trimSlashes({ value }: { value: string }): string {
  let start = 0;
  let end = value.length;
  while (start < end && value[start] === "/") start += 1;
  while (end > start && value[end - 1] === "/") end -= 1;
  return value.slice(start, end);
}

/** Normalize a configured prefix: no leading slash, one trailing slash, or empty. */
export function normalizePrefix({
  prefix,
}: {
  prefix: string | undefined;
}): string {
  const trimmed = trimSlashes({ value: prefix ?? "" });
  return trimmed === "" ? "" : `${trimmed}/`;
}

/**
 * Objects as S3 objects. A write buffers at most one part (16 MiB by default)
 * in memory: an object that fits one part is verified and then stored with one
 * PUT; a bigger one streams as a multipart upload. Either way the bytes are
 * hashed while they pass and the upload is only COMPLETED (made visible) after
 * the SHA-256 and size match; on any mismatch or failure the multipart upload
 * is aborted, so a wrong object never exists under the object's name.
 */
export function createS3Backend({
  client,
  prefix,
  partBytes = DEFAULT_PART_BYTES,
}: {
  client: S3Client;
  prefix: string;
  partBytes?: number;
}): StorageBackend {
  const keyOf = ({
    namespace,
    sha256,
  }: {
    namespace: string;
    sha256: string;
  }) => objectKey({ prefix, namespace, sha256 });

  return {
    async put({ namespace, sha256, size, contentType, body }) {
      const key = keyOf({ namespace, sha256 });
      const present = await client.head({ key });
      if (present?.size === size) {
        await body.cancel().catch(() => {});
        return;
      }
      const accumulator = new Sha256Accumulator({ sha256, size });
      const reader = body.getReader();
      let pending: Uint8Array[] = [];
      let pendingBytes = 0;
      let uploadId: string | undefined;
      const parts: { partNumber: number; etag: string }[] = [];

      const takePart = (): Uint8Array => {
        const part = Buffer.concat(pending, pendingBytes);
        pending = [];
        pendingBytes = 0;
        return part;
      };

      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          accumulator.update({ chunk: value });
          pending.push(value);
          pendingBytes += value.byteLength;
          while (pendingBytes >= partBytes) {
            // Take exactly one part; keep the remainder for the next one.
            const all = takePart();
            const part = all.subarray(0, partBytes);
            const rest = all.subarray(partBytes);
            if (rest.byteLength > 0) {
              pending = [rest];
              pendingBytes = rest.byteLength;
            }
            uploadId ??= await client.createMultipartUpload({
              key,
              contentType,
            });
            const partNumber = parts.length + 1;
            const etag = await client.uploadPart({
              key,
              uploadId,
              partNumber,
              body: part,
            });
            parts.push({ partNumber, etag });
          }
        }
        // Nothing becomes visible before this check passes.
        accumulator.assertMatches();

        if (uploadId === undefined) {
          await client.putObject({ key, body: takePart(), contentType });
          return;
        }
        if (pendingBytes > 0) {
          const partNumber = parts.length + 1;
          const etag = await client.uploadPart({
            key,
            uploadId,
            partNumber,
            body: takePart(),
          });
          parts.push({ partNumber, etag });
        }
        await client.completeMultipartUpload({ key, uploadId, parts });
      } catch (error) {
        if (uploadId !== undefined) {
          await client.abortMultipartUpload({ key, uploadId }).catch(() => {});
        }
        await reader.cancel().catch(() => {});
        throw error;
      }
    },

    async get({ namespace, sha256, range }) {
      const result = await client.get({
        key: keyOf({ namespace, sha256 }),
        ...(range ? { range } : {}),
      });
      return result;
    },

    async head({ namespace, sha256 }) {
      return client.head({ key: keyOf({ namespace, sha256 }) });
    },

    async delete({ namespace, sha256 }) {
      await client.delete({ key: keyOf({ namespace, sha256 }) });
    },

    async list({ namespace, cursor, limit = 1000 }) {
      if (!NAMESPACE.test(namespace))
        throw new Error(`Invalid storage namespace "${namespace}".`);
      const page = await client.list({
        prefix: `${prefix}${namespace}/`,
        maxKeys: Math.min(limit, 1000),
        ...(cursor ? { continuationToken: cursor } : {}),
      });
      const items = page.items.flatMap((item) => {
        const sha256 = item.key.split("/").at(-1) ?? "";
        return SHA256.test(sha256) ? [{ sha256, size: item.size }] : [];
      });
      return {
        items,
        ...(page.nextToken ? { nextCursor: page.nextToken } : {}),
      };
    },
  };
}
