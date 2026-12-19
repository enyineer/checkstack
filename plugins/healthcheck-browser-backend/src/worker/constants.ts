/**
 * Constants shared by the host and the sandboxed worker. The worker imports
 * only files in this directory (plus Playwright), because the sandbox binds
 * just this directory and the Playwright packages.
 */

/** Every protocol line the worker writes to stdout starts with this. */
export const EVENT_PREFIX = "@@CSB@@ ";

/** Longest text a pattern is ever tested against (URL, title, element text). */
export const MAX_PATTERN_INPUT_CHARS = 10_000;

/** Longest text kept of an extracted or returned value. */
export const MAX_VARIABLE_CHARS = 2000;

/** What a masked secret is replaced with in text. */
export const MASK = "••••••";

/** The message of anything thrown (the worker imports no workspace package, so no shared helper). */
export function messageOf(error: unknown): string {
  if (typeof error === "object" && error !== null && "message" in error) {
    const { message } = error;
    if (typeof message === "string") return message;
  }
  return String(error);
}

/** Whether a thrown value is Playwright's `TimeoutError`. */
export function isTimeoutError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && error.name === "TimeoutError";
}
