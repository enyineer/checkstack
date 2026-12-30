import { egressErrorText } from "@checkstack/common";
import tls from "node:tls";
import {
  resolveOutboundCaIf,
  readTruncatedText,
  withBoundedBody,
} from "@checkstack/backend-api";
import { signRequest, sha256HexOf, uriEncode } from "./sigv4";

/**
 * The CA list for one request: the system roots, plus Checkstack's trusted
 * certificates when `trust` is on (read per call, never cached), plus the
 * adapter's own `caCertificate`. `undefined` keeps the runtime default trust.
 * A failing provider degrades to the roots (less trust, never more).
 */
export async function resolveS3Ca({
  trust,
  caCertificate,
}: {
  trust: boolean | undefined;
  caCertificate: string | undefined;
}): Promise<string[] | undefined> {
  const trusted = await resolveOutboundCaIf({ trust });
  if (caCertificate === undefined || caCertificate === "") return trusted;
  return [...(trusted ?? tls.rootCertificates), caCertificate];
}

const trimTrailingSlashes = ({ value }: { value: string }): string => {
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end -= 1;
  return value.slice(0, end);
};

/** `fetch` as the client uses it (injectable in tests). */
export type S3Fetch = (
  input: string,
  init: RequestInit & { tls?: { ca?: string } },
) => Promise<Response>;

export interface S3ClientOptions {
  endpoint?: string;
  region: string;
  bucket: string;
  forcePathStyle: boolean;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  /** PEM of a private certificate authority. */
  caCertificate?: string;
  /** Also trust Checkstack's trusted certificates (default on). */
  trustCheckstackCertificates?: boolean;
  fetchImpl?: S3Fetch;
  /** Time limit of a request without a body. Tests shorten it. */
  timeoutMs?: number;
}

const REQUEST_TIMEOUT_MS = 30_000;
/** The slowest upload that is still given time to finish. */
const MIN_UPLOAD_BYTES_PER_MS = 128;

/** An S3 request that did not succeed, with the service's own error code. */
export class S3Error extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(`S3 ${status} ${code}: ${message}`);
    this.name = "S3Error";
  }
}

const tag = ({
  xml,
  name,
}: {
  xml: string;
  name: string;
}): string | undefined =>
  new RegExp(String.raw`<${name}>([\s\S]*?)</${name}>`).exec(xml)?.[1];

const decodeXml = (value: string) =>
  value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");

/** A listing of 1000 keys, the largest XML answer, stays far below this. */
const MAX_ANSWER_BYTES = 8 * 1024 * 1024;

async function failure({ response }: { response: Response }): Promise<S3Error> {
  const { text } = await readTruncatedText({
    response,
    maxBytes: MAX_ANSWER_BYTES,
  }).catch(() => ({ text: "" }));
  return new S3Error(
    response.status,
    tag({ xml: text, name: "Code" }) ?? response.statusText ?? "Error",
    decodeXml(tag({ xml: text, name: "Message" }) ?? text.slice(0, 200)),
  );
}

export interface S3Head {
  size: number;
  contentType?: string;
}

/**
 * The slice of the S3 API the adapter needs, over plain `fetch` with SigV4:
 * single and multipart PUT (with abort), HEAD, ranged GET, DELETE and
 * ListObjectsV2. Works against AWS, MinIO, Cloudflare R2 and GCS (HMAC).
 */
export function createS3Client(options: S3ClientOptions) {
  const doFetch: S3Fetch =
    options.fetchImpl ??
    // Objects are streamed; every other answer is limited below.
    ((input, init) => fetch(input, init));
  const endpoint =
    options.endpoint === undefined
      ? undefined
      : trimTrailingSlashes({ value: options.endpoint });

  // Without an endpoint the region is part of the host name.
  if (endpoint === undefined && !/^[a-z0-9-]+$/i.test(options.region)) {
    throw new Error(
      `"${options.region}" is not an AWS region. Use a region such as us-east-1, or fill in the endpoint.`,
    );
  }

  const target = ({
    key,
    query,
  }: {
    key?: string;
    query?: Record<string, string>;
  }): URL => {
    const encodedKey =
      key === undefined ? "" : uriEncode({ value: key, keepSlash: true });
    let url: URL;
    if (endpoint) {
      const base = new URL(endpoint);
      url = options.forcePathStyle
        ? new URL(
            `${base.origin}${trimTrailingSlashes({ value: base.pathname })}/${options.bucket}${key === undefined ? "" : `/${encodedKey}`}`,
          )
        : new URL(
            `${base.protocol}//${options.bucket}.${base.host}${trimTrailingSlashes({ value: base.pathname })}${key === undefined ? "/" : `/${encodedKey}`}`,
          );
    } else if (options.forcePathStyle) {
      url = new URL(
        `https://s3.${options.region}.amazonaws.com/${options.bucket}${key === undefined ? "" : `/${encodedKey}`}`,
      );
    } else {
      url = new URL(
        `https://${options.bucket}.s3.${options.region}.amazonaws.com${key === undefined ? "/" : `/${encodedKey}`}`,
      );
    }
    for (const [name, value] of Object.entries(query ?? {}))
      url.searchParams.set(name, value);
    return url;
  };

  const send = async ({
    method,
    key,
    query,
    headers = {},
    body,
  }: {
    method: "GET" | "PUT" | "POST" | "DELETE" | "HEAD";
    key?: string;
    query?: Record<string, string>;
    headers?: Record<string, string>;
    body?: Uint8Array;
  }): Promise<Response> => {
    const url = target({ key, query });
    const signed = signRequest({
      method,
      url,
      headers,
      payloadHash: sha256HexOf(body ?? ""),
      accessKeyId: options.accessKeyId,
      secretAccessKey: options.secretAccessKey,
      ...(options.sessionToken ? { sessionToken: options.sessionToken } : {}),
      region: options.region,
    });
    const { host, ...sendable } = signed;
    void host;
    const ca = await resolveS3Ca({
      trust: options.trustCheckstackCertificates,
      caCertificate: options.caCertificate,
    });
    const timeoutMs =
      (options.timeoutMs ?? REQUEST_TIMEOUT_MS) +
      Math.ceil((body?.byteLength ?? 0) / MIN_UPLOAD_BYTES_PER_MS);
    const abort = new AbortController();
    const timer = setTimeout(
      () =>
        abort.abort(
          new DOMException("S3 did not answer in time.", "TimeoutError"),
        ),
      timeoutMs,
    );
    try {
      const response = await doFetch(url.toString(), {
        signal: abort.signal,
        method,
        headers: sendable,
        ...(body === undefined
          ? {}
          : { body: body as Uint8Array<ArrayBuffer> }),
        ...(ca === undefined ? {} : { tls: { ca: ca.join("\n") } }),
      });
      // A download is read at the caller's pace, so only its start is timed.
      if (method === "GET" && key !== undefined) return response;
      // Every other answer is small, so it is read here, under the same limit.
      const bounded = withBoundedBody({ response, maxBytes: MAX_ANSWER_BYTES });
      const answer = await bounded.arrayBuffer();
      return new Response(answer.byteLength === 0 ? null : answer, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    } catch (error) {
      if (
        endpoint &&
        !options.forcePathStyle &&
        egressErrorText({ error }).startsWith("Could not resolve host")
      ) {
        // No `cause`: the generic DNS wording would replace this advice.
        throw new Error(
          `There is no address for "${url.hostname}", which is the bucket name in front of the endpoint. Turn on "Path-style addressing": most self-hosted S3 servers need it.`,
        );
      }
      throw error;
    } finally {
      // A timer that is left running keeps the uploaded part in memory.
      clearTimeout(timer);
    }
  };

  return {
    /** Store a whole object in one request (for objects up to the part size). */
    async putObject({
      key,
      body,
      contentType,
    }: {
      key: string;
      body: Uint8Array;
      contentType: string;
    }): Promise<void> {
      const response = await send({
        method: "PUT",
        key,
        headers: { "content-type": contentType },
        body,
      });
      if (!response.ok) throw await failure({ response });
      await response.arrayBuffer();
    },

    async createMultipartUpload({
      key,
      contentType,
    }: {
      key: string;
      contentType: string;
    }): Promise<string> {
      const response = await send({
        method: "POST",
        key,
        query: { uploads: "" },
        headers: { "content-type": contentType },
      });
      if (!response.ok) throw await failure({ response });
      const uploadId = tag({ xml: await response.text(), name: "UploadId" });
      if (!uploadId)
        throw new Error("S3 did not return a multipart upload id.");
      return uploadId;
    },

    async uploadPart({
      key,
      uploadId,
      partNumber,
      body,
    }: {
      key: string;
      uploadId: string;
      partNumber: number;
      body: Uint8Array;
    }): Promise<string> {
      const response = await send({
        method: "PUT",
        key,
        query: { partNumber: String(partNumber), uploadId },
        body,
      });
      if (!response.ok) throw await failure({ response });
      await response.arrayBuffer();
      const etag = response.headers.get("etag");
      if (!etag)
        throw new Error("S3 did not return an ETag for the uploaded part.");
      return etag;
    },

    async completeMultipartUpload({
      key,
      uploadId,
      parts,
    }: {
      key: string;
      uploadId: string;
      parts: { partNumber: number; etag: string }[];
    }): Promise<void> {
      const xml =
        "<CompleteMultipartUpload>" +
        parts
          .map(
            (part) =>
              `<Part><PartNumber>${part.partNumber}</PartNumber><ETag>${part.etag}</ETag></Part>`,
          )
          .join("") +
        "</CompleteMultipartUpload>";
      const response = await send({
        method: "POST",
        key,
        query: { uploadId },
        headers: { "content-type": "application/xml" },
        body: new TextEncoder().encode(xml),
      });
      const text = await response.text();
      // S3 can answer 200 with an <Error> body when completion fails late.
      if (!response.ok || text.includes("<Error>")) {
        throw new S3Error(
          response.status,
          tag({ xml: text, name: "Code" }) ?? "CompleteFailed",
          decodeXml(
            tag({ xml: text, name: "Message" }) ??
              "The multipart upload could not be completed.",
          ),
        );
      }
    },

    async abortMultipartUpload({
      key,
      uploadId,
    }: {
      key: string;
      uploadId: string;
    }): Promise<void> {
      const response = await send({
        method: "DELETE",
        key,
        query: { uploadId },
      });
      if (!response.ok && response.status !== 404)
        throw await failure({ response });
      await response.arrayBuffer().catch(() => {});
    },

    async head({ key }: { key: string }): Promise<S3Head | undefined> {
      const response = await send({ method: "HEAD", key });
      if (response.status === 404) return undefined;
      if (!response.ok) {
        throw new S3Error(
          response.status,
          response.statusText || "HeadFailed",
          `HEAD ${key} failed`,
        );
      }
      const contentType = response.headers.get("content-type");
      return {
        size: Number(response.headers.get("content-length") ?? 0),
        ...(contentType ? { contentType } : {}),
      };
    },

    /** The object (optionally a byte range) as a stream, or undefined when missing. */
    async get({
      key,
      range,
    }: {
      key: string;
      range?: { start: number; endInclusive?: number };
    }): Promise<
      | {
          stream: ReadableStream<Uint8Array>;
          size: number;
          contentType?: string;
        }
      | undefined
    > {
      const response = await send({
        method: "GET",
        key,
        ...(range
          ? {
              headers: {
                range: `bytes=${range.start}-${range.endInclusive ?? ""}`,
              },
            }
          : {}),
      });
      if (response.status === 404) {
        await response.arrayBuffer().catch(() => {});
        return undefined;
      }
      if (!response.ok) throw await failure({ response });
      const contentRange = response.headers.get("content-range");
      const total = contentRange
        ? Number(contentRange.split("/")[1])
        : undefined;
      const length = Number(response.headers.get("content-length") ?? 0);
      const contentType = response.headers.get("content-type");
      if (!response.body) throw new Error("S3 returned no body.");
      return {
        stream: response.body as ReadableStream<Uint8Array>,
        size: total ?? length,
        ...(contentType ? { contentType } : {}),
      };
    },

    async delete({ key }: { key: string }): Promise<void> {
      const response = await send({ method: "DELETE", key });
      if (!response.ok && response.status !== 404)
        throw await failure({ response });
      await response.arrayBuffer().catch(() => {});
    },

    async list({
      prefix,
      continuationToken,
      maxKeys,
    }: {
      prefix: string;
      continuationToken?: string;
      maxKeys: number;
    }): Promise<{
      items: { key: string; size: number }[];
      nextToken?: string;
    }> {
      const response = await send({
        method: "GET",
        query: {
          "list-type": "2",
          prefix,
          "max-keys": String(maxKeys),
          ...(continuationToken
            ? { "continuation-token": continuationToken }
            : {}),
        },
      });
      if (!response.ok) throw await failure({ response });
      const xml = await response.text();
      const items = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map(
        (match) => ({
          key: decodeXml(tag({ xml: match[1] ?? "", name: "Key" }) ?? ""),
          size: Number(tag({ xml: match[1] ?? "", name: "Size" }) ?? 0),
        }),
      );
      const truncated = tag({ xml, name: "IsTruncated" }) === "true";
      const next = tag({ xml, name: "NextContinuationToken" });
      return {
        items,
        ...(truncated && next ? { nextToken: decodeXml(next) } : {}),
      };
    },
  };
}

export type S3Client = ReturnType<typeof createS3Client>;
