/**
 * Extracts a human-readable message from an unknown error value.
 *
 * Handles Error instances, plain strings, and arbitrary values.
 * Designed as a single source of truth — use this instead of
 * inline `error instanceof Error ? error.message : fallback` patterns.
 *
 * Never returns a blank string: an Error with an empty message (Node's
 * `AggregateError` for a dual-stack connect failure, e.g. SMTP to `localhost`
 * refused on both `::1` and `127.0.0.1`) falls back to its inner errors, its
 * `cause`, its `code`, and finally to `fallback`. A blank message reached the
 * UI as an empty error that rendered nothing at all.
 */
export function extractErrorMessage(
  error: unknown,
  fallback = "An error occurred",
): string {
  return messageOf(error, 0) ?? fallback;
}

const MAX_DEPTH = 3;

function messageOf(error: unknown, depth: number): string | undefined {
  if (depth > MAX_DEPTH) return undefined;
  if (typeof error === "string") return error.trim() === "" ? undefined : error;
  // eslint-disable-next-line no-restricted-syntax -- This IS the canonical implementation
  if (!(error instanceof Error)) return undefined;
  if (error.message.trim() !== "") return error.message;

  const inner = error instanceof AggregateError ? innerMessages(error.errors, depth) : [];
  if (inner.length > 0) return inner.join("; ");

  const cause = messageOf(error.cause, depth + 1);
  if (cause !== undefined) return cause;

  const code: unknown = Reflect.get(error, "code");
  if (typeof code === "string" && code.trim() !== "") return code;
  return undefined;
}

function innerMessages(errors: unknown, depth: number): string[] {
  if (!Array.isArray(errors)) return [];
  const messages = errors
    .map((inner: unknown) => messageOf(inner, depth + 1))
    .filter((message): message is string => message !== undefined);
  return [...new Set(messages)];
}
