import { z } from "zod";
import { ORPCError } from "@orpc/server";

/**
 * Postgres SQLSTATE codes for the error classes a *client* can trigger with bad
 * input. These must surface as 4xx, not 500 - a malformed uuid, an out-of-range
 * integer, an over-long string, or a constraint violation is the caller's
 * mistake, not an internal server error.
 *
 * Without this mapping a `where id = $1` with `$1 = "not-a-uuid"` reaches the
 * driver and throws `22P02`, which oRPC reports as a 500 - making routine
 * fuzzing/probing look like the server is broken and burying genuine 500s.
 *
 * @see https://www.postgresql.org/docs/current/errcodes-appendix.html
 */
const PG_CLIENT_ERROR_CODES: Record<string, { code: "BAD_REQUEST" | "CONFLICT"; message: string }> = {
  // Class 22 — data exception (the caller sent a value the type can't hold).
  "22P02": {
    code: "BAD_REQUEST",
    message: "Invalid input: a value was malformed (e.g. not a valid id).",
  },
  "22003": {
    code: "BAD_REQUEST",
    message: "Invalid input: a numeric value is out of the allowed range.",
  },
  "22001": {
    code: "BAD_REQUEST",
    message: "Invalid input: a text value exceeds the allowed length.",
  },
  "22007": {
    code: "BAD_REQUEST",
    message: "Invalid input: a date/time value is malformed.",
  },
  // Class 23 — integrity-constraint violation.
  "23502": {
    code: "BAD_REQUEST",
    message: "Invalid input: a required value is missing.",
  },
  "23503": {
    code: "BAD_REQUEST",
    message: "Invalid input: a referenced record does not exist.",
  },
  "23505": {
    code: "CONFLICT",
    message: "That record already exists.",
  },
  "23514": {
    code: "BAD_REQUEST",
    message: "Invalid input: a value failed a validation constraint.",
  },
};

// A Postgres driver error carries a SQLSTATE string in `code`. Drizzle may
// rethrow it wrapped, exposing the original on `cause`, so we check both shapes
// (mirrors the catalog-backend `pg-errors` matcher).
const pgErrorSchema = z.object({ code: z.string() });
const wrappedPgErrorSchema = z.object({ cause: pgErrorSchema });

function extractSqlState(error: unknown): string | undefined {
  const direct = pgErrorSchema.safeParse(error);
  if (direct.success) return direct.data.code;
  const wrapped = wrappedPgErrorSchema.safeParse(error);
  if (wrapped.success) return wrapped.data.cause.code;
  return undefined;
}

/**
 * Maps a caught Postgres driver error to an `ORPCError` with the right 4xx
 * status when the SQLSTATE indicates a client-caused fault. Returns `undefined`
 * for anything else (genuine 500s, application errors), so callers fall through
 * to their existing error-logging + rethrow path.
 *
 * The original error is preserved as `cause` for diagnostics; the client-facing
 * message is deliberately generic so we never leak column/constraint names.
 */
export function mapPgErrorToHttp(error: unknown): ORPCError<string, unknown> | undefined {
  // An already-mapped oRPC error (e.g. a handler's own CONFLICT/NOT_FOUND) must
  // pass through untouched.
  if (error instanceof ORPCError) return undefined;
  const sqlState = extractSqlState(error);
  if (!sqlState) return undefined;
  const mapping = PG_CLIENT_ERROR_CODES[sqlState];
  if (!mapping) return undefined;
  return new ORPCError(mapping.code, { message: mapping.message, cause: error });
}

/**
 * True for a deliberate, contract-level REJECTION of the caller: an anonymous
 * caller hitting an authenticated procedure (401), a caller missing an access
 * rule (403), an id that does not exist (404), a conflicting write (409), bad
 * input (400). The authorization layer working exactly as designed is NOT a
 * server fault, so it must not be logged at error level with a stack trace -
 * an unauthenticated visitor loading the app would otherwise fill the log with
 * alarming "RPC ... failed: Authentication required" stacks for every
 * authenticated-only query the page happens to mount.
 *
 * A 5xx `ORPCError` (a handler's own INTERNAL_SERVER_ERROR) is deliberately NOT
 * a client error and keeps its loud logging.
 */
export function isClientRejection(
  error: unknown,
): error is ORPCError<string, unknown> {
  return (
    error instanceof ORPCError && error.status >= 400 && error.status < 500
  );
}

/**
 * SQLSTATE classes and codes that say "the database cannot answer right now":
 * connection exceptions (08), too few resources such as connections or memory
 * (53), a canceled statement or a statement timeout (57014), a server that
 * starts or stops (57P01 to 57P03) and a lock that was not free in time (55P03).
 */
const PG_UNAVAILABLE = /^(08|53)[0-9A-Z]{3}$|^57014$|^57P0[123]$|^55P03$/;

/** What the driver itself says when it gets no connection or loses it: these errors have no code. */
const DRIVER_UNAVAILABLE =
  /^(timeout exceeded when trying to connect|Connection terminated|Query read timeout|Client has encountered a connection error)/;

const errorLinkSchema = z.object({
  /** A driver's code may be a number or missing: then only the message counts. */
  code: z.unknown().optional().transform((code) => (typeof code === "string" ? code : "")),
  message: z.unknown().optional().transform((message) => (typeof message === "string" ? message : "")),
  cause: z.unknown().optional(),
});

/** Longest chain of causes to follow: a cycle must end. */
const MAX_CAUSES = 5;

/**
 * A query that failed because the database is slow or away, as a 503. It is not
 * a fault of the request, and trying again is right: a 500 says "broken" to an
 * API client and to the page, which then does not wait for the server.
 *
 * Undefined for every other error. The driver's text stays in `cause`.
 */
export function mapDatabaseUnavailable(error: unknown): ORPCError<string, unknown> | undefined {
  if (error instanceof ORPCError) return undefined;
  let link: unknown = error;
  for (let depth = 0; depth < MAX_CAUSES; depth++) {
    const parsed = errorLinkSchema.safeParse(link);
    if (!parsed.success) return undefined;
    const { code, message, cause } = parsed.data;
    if (PG_UNAVAILABLE.test(code) || DRIVER_UNAVAILABLE.test(message)) {
      return new ORPCError("SERVICE_UNAVAILABLE", {
        message: "The database does not answer right now. Try again in a moment.",
        cause: error,
      });
    }
    link = cause;
  }
  return undefined;
}
