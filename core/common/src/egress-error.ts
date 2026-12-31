import { extractErrorMessage } from "./error-utils";

/** How a system error code of a connection reads to a person, by code. */
const DNS_CODES = ["ENOTFOUND", "EAI_AGAIN", "EDNS", "ENODATA"];
const TIMEOUT_CODES = ["ETIMEDOUT", "ESOCKETTIMEDOUT", "UND_ERR_CONNECT_TIMEOUT"];
const CLOSED_CODES = ["ECONNRESET", "EPIPE", "ECONNABORTED", "UND_ERR_SOCKET"];
const UNREACHABLE_CODES = ["EHOSTUNREACH", "ENETUNREACH", "EHOSTDOWN", "ENETDOWN", "EADDRNOTAVAIL"];
const SYSTEM_CODES = [
  ...DNS_CODES,
  ...TIMEOUT_CODES,
  ...CLOSED_CODES,
  ...UNREACHABLE_CODES,
  "ECONNREFUSED",
  "EPROTO",
  "EACCES",
  "EPERM",
  "ENOENT",
];

const SYSTEM_TEXT = new RegExp(String.raw`getaddrinfo|\b(?:${SYSTEM_CODES.join("|")})\b`);

/** Whether a text shows a system code ("getaddrinfo ENOTFOUND host"). */
export function hasSystemErrorCode({ text }: { text: string }): boolean {
  return SYSTEM_TEXT.test(text);
}

function errorCodeOf({ error }: { error: unknown }): string | undefined {
  let current = error;
  for (let depth = 0; depth < 4; depth++) {
    if (typeof current !== "object" || current === null) return undefined;
    const code: unknown = Reflect.get(current, "code");
    if (typeof code === "string") return code;
    current = Reflect.get(current, "cause");
  }
  return undefined;
}

/**
 * A failed connection to another system (a mail server, a chat API, Jira) in
 * plain words: "Could not resolve host ..." instead of the raw
 * `getaddrinfo ENOTFOUND`. Every connection test and every notification channel
 * words a failure with it. `host` is the server the caller tried to reach, when
 * it knows it. Anything unrecognized keeps its own message.
 */
export function egressErrorText({
  error,
  host,
}: {
  /** The thrown error, or its text. */
  error: unknown;
  host?: string;
}): string {
  const raw = extractErrorMessage(error);
  const code = errorCodeOf({ error });
  const where = host ? `"${host}"` : "the server";
  const is = (codes: string[]) =>
    (code !== undefined && codes.includes(code)) ||
    new RegExp(String.raw`\b(?:${codes.join("|")})\b`).test(raw);

  if (is(DNS_CODES) || raw.includes("getaddrinfo")) {
    const name = host ?? /(?:ENOTFOUND|EAI_AGAIN)\s+(\S+)/.exec(raw)?.[1];
    return `Could not resolve host${name ? ` "${name}"` : ""}.`;
  }
  if (is(["ECONNREFUSED"]) || /connection refused/i.test(raw)) {
    return `Connection refused${host ? ` by "${host}"` : ""}.`;
  }
  if (is(TIMEOUT_CODES) || /timed out|timeout/i.test(raw)) {
    return `Timed out waiting for ${where}.`;
  }
  if (
    code === "EAUTH" ||
    /invalid login|auth(entication)? (failed|unsuccessful)/i.test(raw)
  ) {
    return "The server rejected the username or password.";
  }
  if (
    (code !== undefined &&
      /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|HOSTNAME_MISMATCH/i.test(code)) ||
    /certificate/i.test(raw)
  ) {
    return `Could not verify the security certificate of ${where}.`;
  }
  if (is(CLOSED_CODES)) return `The connection to ${where} was closed before it answered.`;
  if (is(UNREACHABLE_CODES)) return `There is no network route to ${where}.`;
  if (is(["EPROTO"])) return `Could not open a secure connection to ${where}.`;
  if (is(["EACCES", "EPERM"])) return `Checkstack is not allowed to open the connection to ${where}.`;
  if (is(["ENOENT"])) return "A file that the connection needs does not exist.";
  return raw;
}
