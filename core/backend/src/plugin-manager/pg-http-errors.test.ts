import { describe, expect, test } from "bun:test";
import { ORPCError } from "@orpc/server";
import { mapPgErrorToHttp, isClientRejection, mapDatabaseUnavailable } from "./pg-http-errors";

/**
 * Guards the regression where a client-caused Postgres fault (bad uuid,
 * out-of-range int, over-long string, FK/unique violation) surfaced as a 500
 * instead of a 4xx. The fuzzing pass found that `where id = $1` with a non-uuid
 * `$1` reaches the driver and throws `22P02`, which oRPC reported as 500.
 */
describe("mapPgErrorToHttp", () => {
  test("maps invalid_text_representation (bad uuid/int) to 400", () => {
    const mapped = mapPgErrorToHttp({ code: "22P02" });
    expect(mapped).toBeInstanceOf(ORPCError);
    expect(mapped?.code).toBe("BAD_REQUEST");
  });

  test("maps numeric_value_out_of_range to 400", () => {
    expect(mapPgErrorToHttp({ code: "22003" })?.code).toBe("BAD_REQUEST");
  });

  test("maps string_data_right_truncation to 400", () => {
    expect(mapPgErrorToHttp({ code: "22001" })?.code).toBe("BAD_REQUEST");
  });

  test("maps foreign_key_violation to 400", () => {
    expect(mapPgErrorToHttp({ code: "23503" })?.code).toBe("BAD_REQUEST");
  });

  test("maps unique_violation to 409 CONFLICT", () => {
    expect(mapPgErrorToHttp({ code: "23505" })?.code).toBe("CONFLICT");
  });

  test("unwraps a Drizzle-wrapped driver error via cause", () => {
    const mapped = mapPgErrorToHttp({
      message: "wrapped",
      cause: { code: "22P02" },
    });
    expect(mapped?.code).toBe("BAD_REQUEST");
  });

  test("returns undefined for an unknown SQLSTATE (genuine 500 stays a 500)", () => {
    // 40001 = serialization_failure: a real server fault, not client input.
    expect(mapPgErrorToHttp({ code: "40001" })).toBeUndefined();
  });

  test("returns undefined for a non-Postgres error", () => {
    expect(mapPgErrorToHttp(new Error("boom"))).toBeUndefined();
    expect(mapPgErrorToHttp("nope")).toBeUndefined();
    expect(mapPgErrorToHttp(undefined)).toBeUndefined();
  });

  test("passes an already-mapped ORPCError through untouched (no double-map)", () => {
    const original = new ORPCError("CONFLICT", { message: "dup" });
    expect(mapPgErrorToHttp(original)).toBeUndefined();
  });

  test("does not leak the raw driver message to the client", () => {
    const mapped = mapPgErrorToHttp({
      code: "22001",
      message: 'value too long for column "secret_token"',
    });
    expect(mapped?.message).not.toContain("secret_token");
  });
});

/**
 * Guards the regression where every contract-level 4xx was logged at ERROR with
 * a full stack trace. Opening the app unauthenticated made the backend print an
 * "RPC ... failed: Authentication required" stack for each authenticated-only
 * query the page mounted, which reads as the server breaking when it is in fact
 * the auth layer working.
 */
describe("isClientRejection", () => {
  test("an anonymous caller's 401 is a client rejection, not a server fault", () => {
    expect(
      isClientRejection(
        new ORPCError("UNAUTHORIZED", { message: "Authentication required" }),
      ),
    ).toBe(true);
  });

  test("covers the other contract-level 4xx codes", () => {
    for (const code of [
      "BAD_REQUEST",
      "FORBIDDEN",
      "NOT_FOUND",
      "CONFLICT",
      "UNPROCESSABLE_CONTENT",
      "TOO_MANY_REQUESTS",
    ]) {
      const error = new ORPCError(code);
      expect(error.status).toBeGreaterThanOrEqual(400);
      expect(error.status).toBeLessThan(500);
      expect(isClientRejection(error)).toBe(true);
    }
  });

  test("a 5xx ORPCError stays loud (not a client rejection)", () => {
    expect(isClientRejection(new ORPCError("INTERNAL_SERVER_ERROR"))).toBe(
      false,
    );
    expect(isClientRejection(new ORPCError("SERVICE_UNAVAILABLE"))).toBe(false);
  });

  test("a plain thrown Error stays loud", () => {
    expect(isClientRejection(new Error("boom"))).toBe(false);
    expect(isClientRejection({ code: "22P02" })).toBe(false);
    expect(isClientRejection(undefined)).toBe(false);
  });

  test("an explicit 4xx status on a custom code is honored", () => {
    expect(
      isClientRejection(new ORPCError("PAYMENT_REQUIRED", { status: 402 })),
    ).toBe(true);
  });
});

describe("mapDatabaseUnavailable", () => {
  const wrapped = (cause: unknown) => new Error("Failed query: select 1", { cause });
  const pg = (code: string) => Object.assign(new Error("pg"), { code });

  test("a timeout, a lost connection and a full or stopping server are a 503", () => {
    for (const error of [
      new Error("timeout exceeded when trying to connect"),
      new Error("Connection terminated due to connection timeout"),
      new Error("Connection terminated unexpectedly"),
      pg("57014"),
      pg("53300"),
      pg("08006"),
      pg("57P01"),
    ]) {
      expect(mapDatabaseUnavailable(error)?.status).toBe(503);
      // The query builder wraps the driver's error.
      expect(mapDatabaseUnavailable(wrapped(error))?.status).toBe(503);
    }
  });

  test("the driver's text stays out of the message", () => {
    const mapped = mapDatabaseUnavailable(wrapped(pg("57014")));
    expect(mapped?.message).toBe("The database does not answer right now. Try again in a moment.");
  });

  test("everything else is left alone, also an error that causes itself", () => {
    const loop: { message: string; cause?: unknown } = { message: "x" };
    loop.cause = loop;
    for (const error of [pg("22P02"), pg("42P01"), new Error("boom"), new ORPCError("NOT_FOUND"), loop, undefined]) {
      expect(mapDatabaseUnavailable(error)).toBeUndefined();
    }
  });
});
