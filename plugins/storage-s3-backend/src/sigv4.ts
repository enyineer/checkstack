import { createHash, createHmac } from "node:crypto";

/**
 * AWS Signature Version 4 for one request. The platform signs its own S3
 * requests (instead of using a client library) so it controls the HTTP layer:
 * multipart uploads that can be aborted when a checksum does not match, a
 * custom certificate authority, and the process proxy settings.
 */

const sha256Hex = (data: string | Uint8Array) =>
  createHash("sha256").update(data).digest("hex");
const hmac = (key: Buffer | string, data: string) =>
  createHmac("sha256", key).update(data).digest();

/** RFC 3986 encoding of one path segment or query value (S3 does not double-encode). */
export function uriEncode({
  value,
  keepSlash = false,
}: {
  value: string;
  keepSlash?: boolean;
}): string {
  let out = "";
  for (const byte of Buffer.from(value, "utf8")) {
    const char = String.fromCodePoint(byte);
    out +=
      /[A-Za-z0-9\-._~]/.test(char) || (keepSlash && char === "/")
        ? char
        : `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return out;
}

export interface SignedRequest {
  method: string;
  /** Absolute, already path-encoded URL (query string included, in any order). */
  url: URL;
  /** Headers to send and sign (lower-case names). `host` and the x-amz-* ones are added. */
  headers: Record<string, string>;
  /** SHA-256 hex of the body, or `UNSIGNED-PAYLOAD`. */
  payloadHash: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  region: string;
  service?: string;
  now?: Date;
}

/** The headers to send: the given ones plus host, x-amz-date, x-amz-content-sha256 and Authorization. */
export function signRequest(request: SignedRequest): Record<string, string> {
  const now = request.now ?? new Date();
  const amzDate = now.toISOString().replaceAll(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const service = request.service ?? "s3";

  const headers: Record<string, string> = {
    ...request.headers,
    host: request.url.host,
    "x-amz-content-sha256": request.payloadHash,
    "x-amz-date": amzDate,
    ...(request.sessionToken
      ? { "x-amz-security-token": request.sessionToken }
      : {}),
  };
  const names = Object.keys(headers)
    .map((name) => name.toLowerCase())
    .toSorted();
  const canonicalHeaders = names
    .map(
      (name) =>
        `${name}:${(headers[name] ?? "").trim().replaceAll(/\s+/g, " ")}\n`,
    )
    .join("");
  const signedHeaders = names.join(";");

  const query = [...request.url.searchParams.entries()]
    .map(
      ([key, value]) =>
        [uriEncode({ value: key }), uriEncode({ value })] as const,
    )
    .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");

  const canonicalRequest = [
    request.method,
    request.url.pathname,
    query,
    canonicalHeaders,
    signedHeaders,
    request.payloadHash,
  ].join("\n");

  const scope = `${dateStamp}/${request.region}/${service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");
  const signingKey = hmac(
    hmac(
      hmac(hmac(`AWS4${request.secretAccessKey}`, dateStamp), request.region),
      service,
    ),
    "aws4_request",
  );
  const signature = createHmac("sha256", signingKey)
    .update(stringToSign)
    .digest("hex");

  return {
    ...headers,
    authorization: `AWS4-HMAC-SHA256 Credential=${request.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

export { sha256Hex as sha256HexOf };
