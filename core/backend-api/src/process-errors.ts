import { extractErrorMessage } from "@checkstack/common";
import { getPlatformMeter } from "./instrumentation";

/**
 * Codes of a connection or a stream that broke: the other side is gone, and
 * nothing in this process is in an unknown state because of it.
 */
const BROKEN_CONNECTION_CODES = new Set([
  "EAI_AGAIN",
  "ECONNABORTED",
  "ECONNREFUSED",
  "ECONNRESET",
  "EHOSTDOWN",
  "EHOSTUNREACH",
  "EMSGSIZE",
  "ENETDOWN",
  "ENETRESET",
  "ENETUNREACH",
  "ENOBUFS",
  "ENOSPC",
  "ENOTCONN",
  "ENOTFOUND",
  "EPIPE",
  "EPROTO",
  "ESHUTDOWN",
  "ETIMEDOUT",
]);
const BROKEN_CONNECTION_PREFIXES = ["ERR_SOCKET_", "ERR_SSL_", "ERR_STREAM_", "ERR_TLS_"];

/** Whether an error only says that a connection or a stream broke. */
export function isBrokenConnection(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return false;
  }
  const { code } = error;
  return (
    typeof code === "string" &&
    (BROKEN_CONNECTION_CODES.has(code) ||
      BROKEN_CONNECTION_PREFIXES.some((prefix) => code.startsWith(prefix)))
  );
}

/** The same report is written once per this time, so a loop cannot fill a disk. */
const REPEAT_AFTER_MS = 10_000;

function describe(error: unknown): string {
  if (typeof error !== "object" || error === null || !("stack" in error)) {
    return extractErrorMessage(error, String(error));
  }
  const cause =
    "cause" in error && error.cause !== undefined
      ? `\n  Caused by: ${extractErrorMessage(error.cause, String(error.cause))}`
      : "";
  return `${String(error.stack)}${cause}`;
}

/** What to do with an error nobody handled; see {@link installProcessErrorHandlers}. */
export function createProcessErrorHandlers({
  logger,
  onFatal,
  now = Date.now,
}: {
  logger: { error: (message: string) => void };
  onFatal: () => void;
  now?: () => number;
}): Record<"unhandledRejection" | "uncaughtException", (error: unknown) => void> {
  const counter = getPlatformMeter().createCounter({
    name: "checkstack.process.unhandled_errors",
    description: "Errors no code handled, by kind and whether the process ends",
    unit: "{error}",
  });
  let last: { text: string; at: number } | undefined;
  let fatal = false;

  const report = ({
    kind,
    title,
    error,
    ends,
  }: {
    kind: string;
    title: string;
    error: unknown;
    ends: boolean;
  }) => {
    counter.add({ value: 1, attributes: { kind, fatal: ends } });
    const text = `${title}: ${describe(error)}`;
    const at = now();
    if (last?.text === text && at - last.at < REPEAT_AFTER_MS) return;
    last = { text, at };
    logger.error(text);
  };

  return {
    unhandledRejection: (error) => {
      report({
        kind: "rejection",
        title: "Unhandled promise rejection, the process keeps running",
        error,
        ends: false,
      });
    },
    uncaughtException: (error) => {
      const ends = !isBrokenConnection(error);
      report({
        kind: "exception",
        title: ends
          ? "Unhandled error, the process shuts down"
          : "Unhandled connection error, the process keeps running",
        error,
        ends,
      });
      if (!ends || fatal) return;
      fatal = true;
      onFatal();
    },
  };
}

/**
 * The safety net of a process that talks to many systems it does not control.
 *
 * Without it, one missed `catch` or one socket without an `error` listener ends
 * the process at once: every check, page and call on this instance stops, and
 * no log line of ours says why. A rejected promise has already unwound the work
 * it belongs to, and a broken connection concerns that connection only, so the
 * process goes on after either. Any other exception may have left something half
 * done: `onFatal` shuts down in order and exits with a code other than 0, and
 * whatever supervises the process starts a new one.
 *
 * This does not replace handling an error where it happens. Install it once the
 * process has started: an error during the start must still end it.
 */
export function installProcessErrorHandlers(
  args: Parameters<typeof createProcessErrorHandlers>[0],
): void {
  const handlers = createProcessErrorHandlers(args);
  process.on("unhandledRejection", handlers.unhandledRejection);
  process.on("uncaughtException", handlers.uncaughtException);
}
