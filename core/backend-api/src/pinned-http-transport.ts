/**
 * Single-hop HTTP(S) transport that connects to EXACTLY a pre-validated set of
 * addresses. This is the default transport behind `createGuardedFetch` and is
 * what closes the DNS-rebind TOCTOU window: `fetch(url)` would re-resolve the
 * hostname at connect time (a short-TTL name could answer a public IP to the
 * guard and `169.254.169.254` to the socket), whereas this transport hands the
 * socket layer a custom `lookup` that only ever returns the addresses the guard
 * already checked - it never consults DNS again.
 *
 * Built on `node:http` / `node:https` (Bun honors the `lookup` option there),
 * so the URL keeps its hostname: the `Host` header, TLS SNI and certificate
 * verification all use the real name, and `Response.url` is the real URL.
 *
 * The result is a real `Response` that mirrors what `fetch` hands back:
 * status / statusText, every header (multiple `set-cookie` preserved), a
 * streaming body, transparent `gzip` / `deflate` / `br` / `zstd` decoding, and
 * the same default request headers Bun's `fetch` sends (`accept`,
 * `accept-encoding`, `user-agent`). Redirects are NOT followed here - the
 * guarded fetch follows them hop by hop, re-validating each hop.
 *
 * @module
 */

import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import zlib from "node:zlib";
import { Transform, type Readable } from "node:stream";
import { findBlockingCidr, SsrfBlockedError } from "./ssrf-guard";

/** The TLS settings a pinned request takes (the ones `fetch`'s `tls` names). */
export interface PinnedTlsOptions {
  ca?: string | string[];
  cert?: string;
  key?: string;
  rejectUnauthorized?: boolean;
}

/** One validated address the connection may use. */
export interface PinnedAddress {
  address: string;
  family: 4 | 6;
}

/**
 * Build a socket `lookup` that resolves ANY hostname to the pinned, validated
 * address set and nothing else. Every address is re-checked against the
 * denylist at connect time (defense in depth), and the `family` hint the
 * socket layer passes is honored.
 */
export function createPinnedLookup({
  host,
  addresses,
  denyCidrs,
}: {
  host: string;
  addresses: readonly PinnedAddress[];
  denyCidrs: readonly string[];
}): LookupFunction {
  return (_hostname, options, callback) => {
    for (const { address } of addresses) {
      const blocking = findBlockingCidr({ ip: address, denyCidrs });
      if (blocking !== null) {
        callback(
          new SsrfBlockedError({ host, blockedIp: address, cidr: blocking }),
          "",
        );
        return;
      }
    }
    const wantedFamily =
      options.family === 4 || options.family === "IPv4"
        ? 4
        : options.family === 6 || options.family === "IPv6"
          ? 6
          : undefined;
    const usable =
      wantedFamily === undefined
        ? addresses
        : addresses.filter((a) => a.family === wantedFamily);
    const first = usable[0];
    if (first === undefined) {
      const error: NodeJS.ErrnoException = new Error(
        `no validated address of family ${String(wantedFamily)} for ${host}`,
      );
      error.code = "ENOTFOUND";
      callback(error, "");
      return;
    }
    if (options.all === true) {
      // The `all` overload of the callback takes an address array.
      (
        callback as unknown as (
          err: NodeJS.ErrnoException | null,
          addresses: PinnedAddress[],
        ) => void
      )(null, [...usable]);
      return;
    }
    callback(null, first.address, first.family);
  };
}

/** Statuses that never carry a response body. */
const NULL_BODY_STATUSES = new Set([101, 103, 204, 205, 304]);

/** `fetch`'s default request headers (Bun), applied when the caller omits them. */
function defaultRequestHeaders(): Record<string, string> {
  const userAgent =
    typeof navigator === "undefined" ? "Bun" : navigator.userAgent;
  return {
    accept: "*/*",
    "accept-encoding": "gzip, deflate, br, zstd",
    "user-agent": userAgent,
  };
}

/**
 * Serialize a `RequestInit.body` to bytes, plus the content-type a `fetch`
 * would derive for it (URLSearchParams, FormData, Blob). A plain string body
 * gets NO implicit content-type, matching Bun's `fetch`.
 */
async function serializeBody(
  body: RequestInit["body"],
): Promise<{ bytes: Uint8Array | undefined; contentType: string | undefined }> {
  if (body === undefined || body === null) {
    return { bytes: undefined, contentType: undefined };
  }
  if (typeof body === "string") {
    return { bytes: new TextEncoder().encode(body), contentType: undefined };
  }
  if (body instanceof ArrayBuffer) {
    return { bytes: new Uint8Array(body), contentType: undefined };
  }
  if (ArrayBuffer.isView(body)) {
    return {
      bytes: new Uint8Array(body.buffer, body.byteOffset, body.byteLength),
      contentType: undefined,
    };
  }
  // URLSearchParams / FormData / Blob / ReadableStream: let the platform's own
  // Request serialization produce the exact bytes + content-type fetch would.
  // POST is only a carrier so the body is accepted regardless of the method.
  const carrier = new Request("http://serialize.invalid/", {
    method: "POST",
    body,
    duplex: "half",
  } as RequestInit);
  // Read the derived content-type BEFORE consuming the body: Bun drops the
  // implicit header once the body has been read.
  const contentType = carrier.headers.get("content-type") ?? undefined;
  return { bytes: new Uint8Array(await carrier.arrayBuffer()), contentType };
}

/**
 * Wrap a decoded node stream in a web `ReadableStream`, honoring backpressure
 * and tearing the request down when the consumer cancels.
 */
function toWebStream({
  source,
  onCancel,
}: {
  source: Readable;
  onCancel: () => void;
}): ReadableStream<Uint8Array> {
  let done = false;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      source.on("data", (chunk: Buffer | string) => {
        if (done) return;
        const bytes =
          typeof chunk === "string"
            ? new TextEncoder().encode(chunk)
            : new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
        controller.enqueue(bytes);
        if ((controller.desiredSize ?? 1) <= 0) source.pause();
      });
      source.once("end", () => {
        if (done) return;
        done = true;
        controller.close();
      });
      source.once("error", (error) => {
        if (done) return;
        done = true;
        controller.error(error);
      });
    },
    pull() {
      source.resume();
    },
    cancel() {
      done = true;
      source.destroy();
      onCancel();
    },
  });
}

/** zlib options mirroring undici's lenient decoding (tolerates truncation). */
const ZLIB_FLUSH = {
  flush: zlib.constants.Z_SYNC_FLUSH,
  finishFlush: zlib.constants.Z_SYNC_FLUSH,
};

/** Build the decoder for ONE content-coding, or null for an unknown one. */
function decoderFor(coding: string): Transform | null {
  switch (coding) {
    case "gzip":
    case "x-gzip": {
      return zlib.createGunzip(ZLIB_FLUSH);
    }
    case "deflate": {
      return createDeflateDecoder();
    }
    case "br": {
      return zlib.createBrotliDecompress({
        flush: zlib.constants.BROTLI_OPERATION_FLUSH,
        finishFlush: zlib.constants.BROTLI_OPERATION_FLUSH,
      });
    }
    case "zstd": {
      return typeof zlib.createZstdDecompress === "function"
        ? zlib.createZstdDecompress()
        : null;
    }
    default: {
      return null;
    }
  }
}

/**
 * `deflate` in the wild is either zlib-wrapped (RFC 1950, the spec) or raw
 * (RFC 1951, what some servers send). `fetch` accepts both, so peek at the
 * first byte: a zlib header has compression method 8 in its low nibble.
 */
function createDeflateDecoder(): Transform {
  let inner: zlib.Inflate | zlib.InflateRaw | undefined;
  const out: Transform = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      if (inner === undefined) {
        inner =
          chunk.length > 0 && ((chunk[0] ?? 0) & 0x0F) === 8
            ? zlib.createInflate(ZLIB_FLUSH)
            : zlib.createInflateRaw(ZLIB_FLUSH);
        inner.on("data", (decoded: Buffer) => out.push(decoded));
        inner.on("error", (error) => out.destroy(error));
      }
      inner.write(chunk, () => callback());
    },
    flush(callback) {
      if (inner === undefined) {
        callback();
        return;
      }
      inner.once("end", () => callback());
      inner.end();
    },
  });
  return out;
}

/**
 * Apply the response's content-codings (in reverse order of application).
 * An unknown coding leaves the body as received, like `fetch`.
 */
function decodeBody({
  source,
  contentEncoding,
}: {
  source: Readable;
  contentEncoding: string | undefined;
}): Readable {
  if (!contentEncoding) return source;
  const codings = contentEncoding
    .toLowerCase()
    .split(",")
    .map((c) => c.trim())
    .filter((c) => c.length > 0 && c !== "identity")
    .toReversed();
  const decoders: Transform[] = [];
  for (const coding of codings) {
    const decoder = decoderFor(coding);
    if (decoder === null) return source;
    decoders.push(decoder);
  }
  let stream: Readable = source;
  for (const decoder of decoders) {
    const upstream = stream;
    upstream.on("error", (error) => decoder.destroy(error));
    stream = upstream.pipe(decoder);
  }
  return stream;
}

/** Copy node's raw header pairs into a `Headers` (keeps every set-cookie). */
function toHeaders(rawHeaders: readonly string[]): Headers {
  const headers = new Headers();
  for (let i = 0; i + 1 < rawHeaders.length; i += 2) {
    const name = rawHeaders[i]!;
    const value = rawHeaders[i + 1]!;
    try {
      headers.append(name, value);
    } catch {
      // A header name/value the WHATWG Headers rejects is dropped, as fetch does.
    }
  }
  return headers;
}

/**
 * Issue ONE HTTP(S) request (no redirect following) to `url`, connecting only
 * to `addresses`. Rejects with the signal's reason on abort, exactly like
 * `fetch`.
 */
export async function pinnedHttpRequest({
  url,
  init,
  addresses,
  denyCidrs,
  tls,
}: {
  url: string;
  init: RequestInit;
  addresses: readonly PinnedAddress[];
  denyCidrs: readonly string[];
  /** TLS settings of an https request: trusted CAs, client certificate. */
  tls?: PinnedTlsOptions;
}): Promise<Response> {
  const parsed = new URL(url);
  const isHttps = parsed.protocol === "https:";
  const method = (init.method ?? "GET").toUpperCase();
  const signal = init.signal ?? undefined;
  if (signal?.aborted) throw signal.reason;

  const { bytes, contentType } = await serializeBody(init.body);

  const headers = new Headers(init.headers);
  for (const [name, value] of Object.entries(defaultRequestHeaders())) {
    if (!headers.has(name)) headers.set(name, value);
  }
  if (contentType !== undefined && !headers.has("content-type")) {
    headers.set("content-type", contentType);
  }
  // fetch sends an explicit length for a body, and `0` for a bodyless
  // non-GET/HEAD request (node would otherwise chunk-encode it).
  const isBodylessMethod = method === "GET" || method === "HEAD";
  if (bytes !== undefined && (bytes.byteLength > 0 || !isBodylessMethod)) {
    headers.set("content-length", String(bytes.byteLength));
  } else if (bytes === undefined && !isBodylessMethod) {
    headers.set("content-length", "0");
  }
  const outgoing: Record<string, string> = {};
  for (const [name, value] of headers) outgoing[name] = value;

  const lookup = createPinnedLookup({
    host: parsed.hostname,
    addresses,
    denyCidrs,
  });
  const hostname =
    parsed.hostname.startsWith("[") && parsed.hostname.endsWith("]")
      ? parsed.hostname.slice(1, -1)
      : parsed.hostname;
  const options: https.RequestOptions = {
    protocol: parsed.protocol,
    hostname,
    port: parsed.port === "" ? (isHttps ? 443 : 80) : Number(parsed.port),
    path: `${parsed.pathname}${parsed.search}`,
    method,
    headers: outgoing,
    lookup,
    // A fresh connection per request: a pooled keep-alive socket could have
    // been opened by another guard instance with a looser denylist.
    agent: false,
    ...(isHttps ? tls : {}),
  };

  return new Promise<Response>((resolve, reject) => {
    let settled = false;
    let bodyStream: Readable | undefined;
    const onAbort = () => {
      const reason: unknown = signal?.reason;
      request.destroy();
      if (bodyStream === undefined) {
        if (!settled) {
          settled = true;
          reject(reason);
        }
      } else {
        // An abort reason is a DOMException (AbortError / TimeoutError); the
        // body stream errors with it so a pending read rejects like fetch.
        bodyStream.destroy(reason as Error);
      }
    };
    const cleanup = () => signal?.removeEventListener("abort", onAbort);

    const request = (isHttps ? https : http).request(options, (incoming) => {
      const status = incoming.statusCode ?? 0;
      const responseHeaders = toHeaders(incoming.rawHeaders);
      const hasBody = method !== "HEAD" && !NULL_BODY_STATUSES.has(status);
      let body: ReadableStream<Uint8Array> | null = null;
      if (hasBody) {
        bodyStream = decodeBody({
          source: incoming,
          contentEncoding: responseHeaders.get("content-encoding") ?? undefined,
        });
        bodyStream.once("end", cleanup);
        bodyStream.once("error", cleanup);
        body = toWebStream({
          source: bodyStream,
          onCancel: () => {
            cleanup();
            request.destroy();
          },
        });
      } else {
        incoming.resume();
        cleanup();
      }
      let response: Response;
      try {
        response = new Response(body, {
          status,
          statusText: incoming.statusMessage ?? "",
          headers: responseHeaders,
        });
      } catch (error) {
        settled = true;
        cleanup();
        request.destroy();
        reject(error);
        return;
      }
      // A constructed Response has an empty `url`; surface the real one like
      // fetch does (never an IP - the URL keeps its hostname).
      Object.defineProperty(response, "url", { value: url });
      settled = true;
      resolve(response);
    });

    request.on("error", (error) => {
      cleanup();
      if (settled) return;
      settled = true;
      reject(signal?.aborted ? signal.reason : error);
    });
    signal?.addEventListener("abort", onAbort, { once: true });

    if (bytes !== undefined && bytes.byteLength > 0) request.write(bytes);
    request.end();
  });
}
