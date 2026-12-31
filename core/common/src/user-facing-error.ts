import { egressErrorText } from "./egress-error";
import { extractErrorMessage } from "./error-utils";

/**
 * What kind of failure a person is looking at. It decides what they can do:
 *
 * - `offline`   no answer at all: wait, the app tries again by itself.
 * - `server`    the server answered with a fault (5xx): try again.
 * - `denied`    not allowed (403): trying again cannot help.
 * - `signedOut` the session ended (401): sign in.
 * - `missing`   the thing is not there (404).
 * - `other`     everything else; the message says what is wrong.
 */
export type UserFacingErrorKind =
  | "offline"
  | "server"
  | "denied"
  | "signedOut"
  | "missing"
  | "other";

export interface UserFacingError {
  kind: UserFacingErrorKind;
  /** One plain sentence. Never an HTTP status text, never a stack trace. */
  message: string;
  /**
   * The raw text, when `message` does not already say it. Show it folded away
   * and only to signed-in people, never on a public page.
   */
  details?: string;
}

/** The sentence for a failure that says nothing about its own reason. */
export const GENERIC_ERROR_TEXT = "Something went wrong. Try again in a moment.";
export const SERVER_ERROR_TEXT =
  "Something went wrong on the server. Try again in a moment.";
export const OFFLINE_ERROR_TEXT = "Checkstack cannot be reached.";
export const MISSING_ERROR_TEXT = "It does not exist or was deleted.";

/**
 * Every standard HTTP reason phrase (and the default texts of oRPC, which are
 * the same). A message that is only one of these was written by a protocol, not
 * for a person.
 */
export const HTTP_REASON_PHRASES: Readonly<Record<number, readonly string[]>> = {
  400: ["Bad Request"],
  401: ["Unauthorized"],
  402: ["Payment Required"],
  403: ["Forbidden"],
  404: ["Not Found"],
  405: ["Method Not Allowed", "Method Not Supported"],
  406: ["Not Acceptable"],
  407: ["Proxy Authentication Required"],
  408: ["Request Timeout", "Timeout"],
  409: ["Conflict"],
  410: ["Gone"],
  411: ["Length Required"],
  412: ["Precondition Failed"],
  413: ["Payload Too Large", "Content Too Large", "Request Entity Too Large"],
  414: ["URI Too Long"],
  415: ["Unsupported Media Type"],
  416: ["Range Not Satisfiable"],
  417: ["Expectation Failed"],
  421: ["Misdirected Request"],
  422: ["Unprocessable Entity", "Unprocessable Content"],
  423: ["Locked"],
  424: ["Failed Dependency"],
  425: ["Too Early"],
  426: ["Upgrade Required"],
  428: ["Precondition Required"],
  429: ["Too Many Requests"],
  431: ["Request Header Fields Too Large"],
  451: ["Unavailable For Legal Reasons"],
  499: ["Client Closed Request"],
  500: ["Internal Server Error"],
  501: ["Not Implemented"],
  502: ["Bad Gateway"],
  503: ["Service Unavailable", "Service Temporarily Unavailable"],
  504: ["Gateway Timeout"],
  505: ["HTTP Version Not Supported"],
  507: ["Insufficient Storage"],
  508: ["Loop Detected"],
  511: ["Network Authentication Required"],
};

/** Reason phrase (lower case) to status. */
const STATUS_BY_PHRASE = new Map(
  Object.entries(HTTP_REASON_PHRASES).flatMap(([status, phrases]) =>
    phrases.map((phrase) => [phrase.toLowerCase(), Number(status)] as const),
  ),
);

function isReasonPhrase(raw: string): boolean {
  return STATUS_BY_PHRASE.has(raw.trim().replace(/\.$/, "").toLowerCase());
}

/** The error codes an RPC error carries when its status got lost. */
const STATUS_BY_CODE: Readonly<Record<string, number>> = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  INTERNAL_SERVER_ERROR: 500,
  NOT_IMPLEMENTED: 501,
  BAD_GATEWAY: 502,
  SERVICE_UNAVAILABLE: 503,
  GATEWAY_TIMEOUT: 504,
};

/** What browsers (and Bun) say when a request got no answer. */
const NO_ANSWER =
  /^(failed to fetch|load failed|networkerror\b.*|network ?error|network request failed|fetch failed|unable to connect\b.*|the (?:internet connection appears to be offline|network connection was lost)\.?|the operation timed out\.?|signal timed out\.?)$/i;

function field({ error, name }: { error: unknown; name: string }): unknown {
  return typeof error === "object" && error !== null ? Reflect.get(error, name) : undefined;
}

/** The HTTP status of a failed request: from the error, its code, or its text. */
function statusOf({ error, raw }: { error: unknown; raw: string }): number | undefined {
  const status = field({ error, name: "status" });
  if (typeof status === "number" && status >= 400) return status;
  const code = field({ error, name: "code" });
  if (typeof code === "string" && Object.hasOwn(STATUS_BY_CODE, code)) {
    return STATUS_BY_CODE[code];
  }
  return STATUS_BY_PHRASE.get(raw.trim().replace(/\.$/, "").toLowerCase());
}

/**
 * A 502 to 504 that Checkstack itself sent with a sentence of its own: another
 * system failed ("GoAlert rejected the API key"), Checkstack did not. A proxy in
 * front of it sends no RPC code, or only the reason phrase.
 */
function reportsOtherSystem({ error, raw }: { error: unknown; raw: string }): boolean {
  const code = field({ error, name: "code" });
  if (typeof code !== "string" || !Object.hasOwn(STATUS_BY_CODE, code)) return false;
  return STATUS_BY_CODE[code] >= 502 && raw !== "" && !isReasonPhrase(raw);
}

function hasNoAnswer({ error, raw }: { error: unknown; raw: string }): boolean {
  const name = field({ error, name: "name" });
  return name === "TimeoutError" || NO_ANSWER.test(raw.trim());
}

/** An error the browser threw because of a bug: its text helps only a developer. */
const PROGRAM_ERRORS = new Set([
  "TypeError",
  "SyntaxError",
  "ReferenceError",
  "RangeError",
  "ZodError",
]);

/**
 * The ONE translation from a failed request to what a person reads. A server
 * fault, a lost connection and a bare status text ("Internal Server Error")
 * become a plain sentence with the raw text under `details`; a message that was
 * written for people stays as it is.
 *
 * ```ts
 * const { message, details } = userFacingError({ error });
 * ```
 */
export function userFacingError({
  error,
  fallback = GENERIC_ERROR_TEXT,
}: {
  error: unknown;
  /** The sentence when the error says nothing useful. */
  fallback?: string;
}): UserFacingError {
  const raw = extractErrorMessage(error, "");
  const failure = (kind: UserFacingErrorKind, message: string): UserFacingError =>
    raw === "" || raw === message ? { kind, message } : { kind, message, details: raw };

  if (hasNoAnswer({ error, raw })) return failure("offline", OFFLINE_ERROR_TEXT);
  const status = statusOf({ error, raw });
  if (reportsOtherSystem({ error, raw })) return failure("other", egressErrorText({ error: raw }));
  if (status !== undefined && status >= 500) return failure("server", SERVER_ERROR_TEXT);

  const bare = isReasonPhrase(raw);
  if (status === 401) {
    // A refused sign-in is a 401 too, and says why ("Invalid email or password").
    return failure("signedOut", bare || raw === "" ? "You are signed out. Sign in again." : raw);
  }
  if (status === 403) {
    return failure("denied", bare || raw === "" ? "You do not have access to this." : raw);
  }
  if (status === 404) {
    return failure("missing", bare || raw === "" ? MISSING_ERROR_TEXT : raw);
  }
  if (bare) {
    if (status === 408) return failure("other", "The answer took too long. Try again in a moment.");
    if (status === 429) return failure("other", "That was too often. Wait a moment and try again.");
    if (status === 409 || status === 412) {
      return failure("other", "Somebody changed this in the meantime. Reload the page and try again.");
    }
    return failure("other", fallback);
  }
  const name = field({ error, name: "name" });
  if (raw === "" || (typeof name === "string" && PROGRAM_ERRORS.has(name))) {
    return failure("other", fallback);
  }
  return failure("other", egressErrorText({ error }));
}

/** The sentence alone, for a toast or a line under a form. */
export function userFacingErrorText({
  error,
  fallback,
}: {
  error: unknown;
  fallback?: string;
}): string {
  return userFacingError({ error, fallback }).message;
}

/**
 * Whether nobody who could answer was reached: no connection, or a proxy that
 * says the server behind it is gone or busy (502, 503, 504). Such a failure
 * passes by itself, so the app asks again on its own. A 502 with a sentence of
 * Checkstack's own is an answer: a system it talks to failed.
 */
export function isUnreachableError({ error }: { error: unknown }): boolean {
  const raw = extractErrorMessage(error, "");
  if (hasNoAnswer({ error, raw })) return true;
  const status = statusOf({ error, raw });
  if (status === 502) return !reportsOtherSystem({ error, raw });
  return status === 503 || status === 504;
}

/** Whether the server gave a final answer (4xx): asking again cannot change it. */
export function isDefinitiveError({ error }: { error: unknown }): boolean {
  const raw = extractErrorMessage(error, "");
  if (hasNoAnswer({ error, raw })) return false;
  const status = statusOf({ error, raw });
  return status !== undefined && status < 500 && status !== 408 && status !== 425 && status !== 429;
}
