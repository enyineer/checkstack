/**
 * The HTTP header that carries a request's correlation id: a caller may send
 * one, every response echoes the id that was used.
 */
export const CORRELATION_ID_HEADER = "x-correlation-id";

/** What a caller may put into the logs of the instance: a short, plain token. */
const VALID = /^[\w.-]{1,128}$/;

/**
 * The id to use for a request: the caller's when it is a plain token of at most
 * 128 characters, else `undefined` (the platform then makes one). The value is
 * written to every log line of the request, so it is never taken verbatim.
 */
export function acceptCorrelationId({
  value,
}: {
  value: string | null | undefined;
}): string | undefined {
  return value && VALID.test(value) ? value : undefined;
}
