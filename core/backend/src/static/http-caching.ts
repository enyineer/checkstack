/**
 * HTTP caching for the statically served frontend (host bundle + runtime
 * plugin remotes).
 *
 * Correctness across N pods and across deploys rests on two rules:
 *
 *  1. A content-hashed file (`/assets/index-DxQ3k1aB.js`) can never change
 *     under the same name, so it is `immutable` for a year.
 *  2. Everything else (the HTML shells, `/favicon.svg`, un-hashed plugin
 *     files) is `no-cache` + a STRONG ETag derived from the response BYTES
 *     only. No mtimes, no inodes, no per-pod state: every pod serving the
 *     same bytes emits the same ETag, so a revalidation that lands on another
 *     pod still gets a 304.
 */
import { createHash } from "node:crypto";
import type { Context } from "hono";
import { isContentHashedFileName } from "@checkstack/common/host";

/** One year, the practical maximum browsers honour. */
export const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";
/** Always revalidate (cheap with an ETag), never serve stale. */
export const REVALIDATE_CACHE_CONTROL = "no-cache";

/**
 * Cache-Control for a file under the host's `/assets/` directory. The host's
 * Vite build content-hashes everything it emits there; a file without a hash is
 * revalidated instead of being cached forever.
 */
export function cacheControlForHostAsset({
  fileName,
}: {
  fileName: string;
}): string {
  return isContentHashedFileName({ fileName })
    ? IMMUTABLE_CACHE_CONTROL
    : REVALIDATE_CACHE_CONTROL;
}

/** Strong ETag of the exact bytes served (deterministic on every pod). */
export function strongEtag({ bytes }: { bytes: Uint8Array | ArrayBuffer }): string {
  const digest = createHash("sha256")
    .update(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))
    .digest("base64url")
    .slice(0, 27);
  return `"${digest}"`;
}

const stripWeak = (value: string) => value.trim().replace(/^W\//, "");

/**
 * Whether an `If-None-Match` header matches `etag`. Weak comparison per RFC
 * 9110 (a `W/` prefix is ignored), `*` matches anything.
 */
export function ifNoneMatchSatisfied({
  header,
  etag,
}: {
  header: string | undefined;
  etag: string;
}): boolean {
  if (!header) return false;
  if (header.trim() === "*") return true;
  const target = stripWeak(etag);
  return header.split(",").some((candidate) => stripWeak(candidate) === target);
}

/**
 * Respond with `body`, applying `cacheControl`. When `etag` is given it is
 * emitted and an matching `If-None-Match` short-circuits to `304 Not Modified`
 * (no body).
 */
export function respondCacheable({
  c,
  body,
  contentType,
  cacheControl,
  etag,
}: {
  c: Context;
  body: ArrayBuffer | string;
  contentType: string;
  cacheControl: string;
  etag?: string;
}): Response {
  c.header("Cache-Control", cacheControl);
  if (etag) {
    c.header("ETag", etag);
    if (
      ifNoneMatchSatisfied({ header: c.req.header("If-None-Match"), etag })
    ) {
      return c.body(null, 304);
    }
  }
  c.header("Content-Type", contentType);
  return typeof body === "string" ? c.body(body) : c.body(body);
}
