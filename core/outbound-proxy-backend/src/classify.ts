import { extractErrorMessage } from "@checkstack/common";
import type { DownloadErrorKind } from "@checkstack/outbound-proxy-common";

/** What a transport failure means, classified. */
export interface ClassifiedError {
  kind: DownloadErrorKind;
  message: string;
  /** Worth another attempt (a transient condition). */
  retriable: boolean;
}

const TLS_UNTRUSTED_CODES = new Set([
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "CERT_UNTRUSTED",
]);
const TLS_OTHER_CODES = new Set([
  "CERT_HAS_EXPIRED",
  "CERT_NOT_YET_VALID",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "ERR_SSL_WRONG_VERSION_NUMBER",
  "ERR_SSL_PROTOCOL_ERROR",
  "CERT_REVOKED",
  "HOSTNAME_MISMATCH",
]);
const DNS_CODES = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "EAI_NODATA",
  "EAI_NONAME",
]);
const CONNECT_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EPIPE",
  "ConnectionRefused",
  "ConnectionClosed",
  "FailedToOpenSocket",
  "UND_ERR_SOCKET",
]);
const TIMEOUT_CODES = new Set([
  "ETIMEDOUT",
  "TimeoutError",
  "UND_ERR_CONNECT_TIMEOUT",
]);

function codeOf(error: unknown): string {
  if (typeof error !== "object" || error === null) return "";
  const record = error as { code?: unknown; name?: unknown };
  if (typeof record.code === "string" && record.code !== "") return record.code;
  return typeof record.name === "string" ? record.name : "";
}

function messageOf(error: unknown): string {
  return extractErrorMessage(error);
}

/**
 * Classify a thrown transport error. `viaProxy` says a proxy sits between us
 * and the origin: a refused or unresolvable connection is then the proxy's
 * address, not the origin's.
 */
export function classifyTransportError({
  error,
  viaProxy,
}: {
  error: unknown;
  viaProxy: boolean;
}): ClassifiedError {
  const code = codeOf(error);
  const message = messageOf(error);
  if (code === "AbortError" || code === "ABORT_ERR") {
    return {
      kind: "aborted",
      message: "The download was cancelled.",
      retriable: false,
    };
  }
  if (TLS_UNTRUSTED_CODES.has(code)) {
    return { kind: "tls-untrusted", message, retriable: false };
  }
  if (
    TLS_OTHER_CODES.has(code) ||
    (code === "" && /certificate|handshake|ssl/i.test(message))
  ) {
    return { kind: "tls-other", message, retriable: false };
  }
  if (
    code === "ERR_PROXY_TUNNEL" ||
    /proxy refused|proxy tunnel/i.test(message)
  ) {
    const status = /\b(\d{3})\b/.exec(message)?.[1];
    if (status === "407") {
      return { kind: "proxy-auth", message, retriable: false };
    }
    return {
      kind: "proxy",
      message,
      retriable: status === "502" || status === "503" || status === "504",
    };
  }
  if (TIMEOUT_CODES.has(code)) {
    return {
      kind: viaProxy ? "proxy" : "timeout",
      message: viaProxy
        ? `Timed out reaching the proxy or through it: ${message}`
        : message,
      retriable: true,
    };
  }
  if (DNS_CODES.has(code)) {
    return viaProxy
      ? {
          kind: "proxy",
          message: `Could not resolve the proxy host: ${message}`,
          retriable: true,
        }
      : { kind: "dns", message, retriable: code === "EAI_AGAIN" };
  }
  if (CONNECT_CODES.has(code)) {
    return viaProxy
      ? {
          kind: "proxy",
          message: `Could not connect to the proxy: ${message}`,
          retriable: true,
        }
      : { kind: "connect", message, retriable: true };
  }
  return { kind: "connect", message, retriable: true };
}

/** Classify an HTTP status that is not a success. */
export function classifyStatus({
  status,
}: {
  status: number;
}): ClassifiedError {
  const message = `The server answered ${status}.`;
  if (status === 401)
    return { kind: "unauthorized", message, retriable: false };
  if (status === 403) return { kind: "forbidden", message, retriable: false };
  if (status === 404 || status === 410)
    return { kind: "not-found", message, retriable: false };
  if (status === 407) {
    return {
      kind: "proxy-auth",
      message: "The proxy asked for authentication (407).",
      retriable: false,
    };
  }
  if (status === 429 || status >= 500) {
    return { kind: "http", message, retriable: true };
  }
  return { kind: "http", message, retriable: false };
}
