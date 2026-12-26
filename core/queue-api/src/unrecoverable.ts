/**
 * Marker carried by {@link UnrecoverableJobError}. Checked structurally (not
 * with `instanceof`) so the error is recognized even when the throwing code and
 * the queue backend load different copies of this package.
 */
const UNRECOVERABLE_MARKER = "__checkstackUnrecoverableJob" as const;

/**
 * Throw this from a queue consumer when retrying the job can never succeed
 * (its persisted data does not match the consumer's payload schema, say). A
 * queue backend that sees it moves the job straight to `failed` instead of
 * spending its retries on it: no retry storm, and the job stays inspectable in
 * the failed list.
 */
export class UnrecoverableJobError extends Error {
  readonly [UNRECOVERABLE_MARKER] = true;

  constructor({ message, cause }: { message: string; cause?: unknown }) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "UnrecoverableJobError";
  }
}

/** True when `error` was thrown as an {@link UnrecoverableJobError}. */
export function isUnrecoverableJobError(
  error: unknown,
): error is UnrecoverableJobError {
  return (
    typeof error === "object" &&
    error !== null &&
    UNRECOVERABLE_MARKER in error &&
    error[UNRECOVERABLE_MARKER] === true
  );
}
