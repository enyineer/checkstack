/**
 * Transport-failure stage classification.
 *
 * A collector fails (throws / returns `error`) ONLY when the probe could not
 * complete (see `.claude/rules/healthcheck-collectors.md`). To show WHERE it
 * stopped (DNS > Connect > TLS > Request > Response) the run executors
 * classify the error. A transport may throw a {@link TransportStageError} to
 * state the stage explicitly; otherwise well-known Node/Bun error codes and
 * messages are mapped.
 */
import { isBrandedInstance } from "@checkstack/common";
import { extractErrorMessage, type TransportStageId } from "@checkstack/common";

const TRANSPORT_STAGE_ERROR_BRAND = Symbol.for("checkstack.backend-api.TransportStageError");

/** An error that knows the transport stage it happened in. */
export class TransportStageError extends Error {
  /** Recognized by `instanceof` across copies of this package. */
  readonly [TRANSPORT_STAGE_ERROR_BRAND] = true as const;

  static [Symbol.hasInstance](value: unknown): boolean {
    return isBrandedInstance({
      self: this,
      base: TransportStageError,
      brand: TRANSPORT_STAGE_ERROR_BRAND,
      value,
    });
  }

  readonly stage: TransportStageId;
  constructor({
    stage,
    message,
    cause,
  }: {
    stage: TransportStageId;
    message: string;
    cause?: unknown;
  }) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "TransportStageError";
    this.stage = stage;
  }
}

const DNS_CODES = new Set(["ENOTFOUND", "EAI_AGAIN", "EAI_NONAME", "EAI_FAIL", "ENODATA"]);
const CONNECT_CODES = new Set([
  "ECONNREFUSED",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EADDRNOTAVAIL",
  "ConnectionRefused",
  "FailedToOpenSocket",
]);
const RESPONSE_CODES = new Set(["ECONNRESET", "EPIPE", "UND_ERR_SOCKET"]);

function codeOf(error: unknown): string | undefined {
  for (let current = error, depth = 0; current && depth < 4; depth++) {
    if (typeof current !== "object") return undefined;
    const record = current as { code?: unknown; cause?: unknown };
    if (typeof record.code === "string") return record.code;
    current = record.cause;
  }
  return undefined;
}

/** Map a transport error to the stage it happened in. */
export function classifyTransportStage(error: unknown): TransportStageId {
  if (error instanceof TransportStageError) return error.stage;
  const code = codeOf(error);
  if (code && DNS_CODES.has(code)) return "dns";
  if (code && CONNECT_CODES.has(code)) return "connect";
  if (code && RESPONSE_CODES.has(code)) return "response";
  if (code && /CERT|TLS|SSL|SELF_SIGNED|UNABLE_TO_VERIFY|HOSTNAME_MISMATCH/i.test(code)) {
    return "tls";
  }
  const message = extractErrorMessage(error).toLowerCase();
  if (/getaddrinfo|dns|resolve host|could not resolve|unable to resolve/.test(message)) {
    return "dns";
  }
  if (/certificate|tls|ssl|handshake/.test(message)) return "tls";
  if (/refused|unreachable|connect(ion)? (failed|timed out)|econn|socket/.test(message)) {
    return "connect";
  }
  return "request";
}

/**
 * Whether an error is a timeout / abort.
 *
 * @public A probe tells a timeout from another transport failure with it.
 */
export function isTimeoutError(error: unknown): boolean {
  const code = codeOf(error);
  if (code === "ETIMEDOUT" || code === "ABORT_ERR" || code === "UND_ERR_HEADERS_TIMEOUT") {
    return true;
  }
  if (error && typeof error === "object" && "name" in error) {
    const name = (error as { name?: unknown }).name;
    if (name === "AbortError" || name === "TimeoutError") return true;
  }
  return /timed? ?out|timeout|aborted/i.test(extractErrorMessage(error));
}

/** The stored description of a transport failure on a run. */
export interface TransportFailureRecord {
  stage: TransportStageId;
  timedOut: boolean;
  message: string;
  /** The error's code ("ECONNREFUSED"), when it has one: some messages only say "Failed to connect". */
  code?: string;
}

/** Describe a transport error for storage on the run. */
export function describeTransportFailure(error: unknown): TransportFailureRecord {
  const code = codeOf(error);
  return {
    stage: classifyTransportStage(error),
    timedOut: isTimeoutError(error),
    message: extractErrorMessage(error),
    ...(code ? { code } : {}),
  };
}
