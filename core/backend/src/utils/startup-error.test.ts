import { describe, expect, it } from "bun:test";
import {
  describeStartupError,
  formatStartupError,
  parseDatabaseTarget,
} from "./startup-error";

const DATABASE_URL = "postgres://checkstack:s3cret@localhost:5432/checkstack";

/** Build an errno-style error like the ones Node/Bun sockets raise. */
function errnoError({
  message,
  fields,
}: {
  message: string;
  fields: Record<string, string | number>;
}): Error {
  return Object.assign(new Error(message), fields);
}

/** Wrap like core init does around migrations. */
function wrapped({ cause }: { cause: unknown }): Error {
  return new Error("❌ Failed to apply core migrations", { cause });
}

describe("parseDatabaseTarget", () => {
  it("masks the password and defaults the port", () => {
    const target = parseDatabaseTarget({
      connectionString: "postgres://u:hunter2@db.internal/app",
    });
    expect(target).toEqual({
      host: "db.internal",
      port: "5432",
      database: "app",
      redacted: "postgres://u:***@db.internal/app",
    });
  });

  it("returns undefined for missing or unparseable input", () => {
    expect(parseDatabaseTarget({ connectionString: undefined })).toBeUndefined();
    expect(parseDatabaseTarget({ connectionString: "not a url" })).toBeUndefined();
  });
});

describe("describeStartupError", () => {
  it("surfaces the cause chain behind a wrapper error", () => {
    const description = describeStartupError({
      error: wrapped({ cause: new Error("boom in plugin x") }),
    });
    expect(description.summary).toBe("❌ Failed to apply core migrations");
    expect(description.causes).toEqual(["boom in plugin x"]);
    expect(description.hint).toBeUndefined();
    expect(description.stack).toContain("boom in plugin x");
  });

  it("explains an empty-message AggregateError (localhost refused on ::1 and 127.0.0.1)", () => {
    const aggregate = Object.assign(
      new AggregateError(
        [
          errnoError({
            message: "connect ECONNREFUSED ::1:5432",
            fields: { code: "ECONNREFUSED", address: "::1", port: 5432 },
          }),
          errnoError({
            message: "connect ECONNREFUSED 127.0.0.1:5432",
            fields: { code: "ECONNREFUSED", address: "127.0.0.1", port: 5432 },
          }),
        ],
        "",
      ),
      { code: "ECONNREFUSED" },
    );
    const description = describeStartupError({
      error: wrapped({ cause: aggregate }),
      databaseUrl: DATABASE_URL,
    });
    expect(description.causes).toEqual([
      "AggregateError (ECONNREFUSED)",
      "connect ECONNREFUSED ::1:5432",
      "connect ECONNREFUSED 127.0.0.1:5432",
    ]);
    expect(description.hint).toContain("Could not connect to PostgreSQL at localhost:5432");
    expect(description.hint).toContain("postgres://checkstack:***@localhost:5432/checkstack");
    expect(description.hint).not.toContain("s3cret");
  });

  it("gives a DNS hint for an unresolvable database host", () => {
    const description = describeStartupError({
      error: wrapped({
        cause: errnoError({
          message: "getaddrinfo ENOTFOUND postgres",
          fields: { code: "ENOTFOUND", hostname: "postgres" },
        }),
      }),
      databaseUrl: "postgres://u:p@postgres:5432/checkstack",
    });
    expect(description.hint).toContain('database host "postgres" could not be resolved');
  });

  it("does not blame the database for a refused connection to another service", () => {
    const description = describeStartupError({
      error: errnoError({
        message: "connect ECONNREFUSED 127.0.0.1:6379",
        fields: { code: "ECONNREFUSED", address: "127.0.0.1", port: 6379 },
      }),
      databaseUrl: DATABASE_URL,
    });
    expect(description.hint).toContain("Could not connect to 127.0.0.1:6379");
    expect(description.hint).not.toContain("PostgreSQL");
  });

  it.each([
    ["28P01", 'password authentication failed for user "x"', "rejected the credentials"],
    ["3D000", 'database "checkstack" does not exist', 'database "checkstack" does not exist'],
    ["42501", "permission denied for database checkstack", "lacks the privileges"],
    ["53300", "sorry, too many clients already", "no free connection slots"],
  ])("maps Postgres SQLSTATE %s to a hint", (code, message, expected) => {
    const description = describeStartupError({
      error: wrapped({ cause: errnoError({ message, fields: { code } }) }),
      databaseUrl: DATABASE_URL,
    });
    expect(description.causes).toEqual([message]);
    expect(description.hint).toContain(expected);
    expect(description.hint).not.toContain("s3cret");
  });

  it("recognises a pool connection timeout", () => {
    const description = describeStartupError({
      error: wrapped({
        cause: new Error("Connection terminated due to connection timeout"),
      }),
      databaseUrl: DATABASE_URL,
    });
    expect(description.hint).toContain("Timed out connecting to PostgreSQL");
  });

  it("handles non-Error values and cause cycles without throwing", () => {
    expect(describeStartupError({ error: "plain string" }).summary).toBe("plain string");
    const a = new Error("a");
    const b = new Error("b", { cause: a });
    Object.assign(a, { cause: b });
    expect(describeStartupError({ error: a }).causes).toEqual(["b"]);
  });
});

describe("formatStartupError", () => {
  it("prints causes and hint, and omits the stack when a hint exists", () => {
    const text = formatStartupError({
      description: {
        summary: "outer",
        causes: ["inner"],
        hint: "do the thing",
        stack: "Error: inner\n    at x",
      },
    });
    expect(text).toBe("outer\n  Caused by: inner\n  Hint: do the thing");
  });

  it("keeps continuation lines of multi-line causes indented", () => {
    const text = formatStartupError({
      description: { summary: "outer", causes: ["Failed query: X\nparams: "] },
    });
    expect(text).toBe("outer\n  Caused by: Failed query: X\n    params:");
  });

  it("falls back to the stack for unrecognised failures", () => {
    const text = formatStartupError({
      description: { summary: "outer", causes: [], stack: "Error: outer\n    at x" },
    });
    expect(text).toContain("Stack: Error: outer");
  });
});
