import { z } from "zod";

/**
 * Turns a fatal startup error into something an operator can act on.
 *
 * Startup failures are usually wrapped (`new Error("Failed to apply core
 * migrations", { cause })`), and the interesting part - "connection refused",
 * "password authentication failed" - lives in the `cause` chain. Node / Bun
 * also raise `AggregateError`s with an EMPTY message when every resolved
 * address of a host (e.g. `::1` and `127.0.0.1` for `localhost`) refuses the
 * connection. Logging only `error.message` therefore hides the real issue.
 *
 * This module walks the whole chain, collects every message (falling back to
 * the error code when a message is empty) and, for well-known connection and
 * Postgres failures, adds a hint that names the config to check.
 */

/** Errno / pg fields we read off an unknown error. All optional. */
const errorFieldsSchema = z
  .object({
    code: z.string().optional(),
    syscall: z.string().optional(),
    address: z.string().optional(),
    hostname: z.string().optional(),
    port: z.union([z.number(), z.string()]).optional(),
    // Error-shaped fields. Read structurally (not via `instanceof Error`) so
    // errors from other realms / driver wrappers are handled the same way.
    name: z.string().optional(),
    message: z.string().optional(),
    stack: z.string().optional(),
    cause: z.unknown().optional(),
    // AggregateError's per-attempt errors (e.g. one per resolved address).
    errors: z.array(z.unknown()).optional(),
  })
  .loose();

type ErrorFields = z.infer<typeof errorFieldsSchema>;

interface ChainEntry {
  message: string;
  fields: ErrorFields;
}

export interface DatabaseTarget {
  host: string;
  port: string;
  database: string;
  /** The connection string with the password masked. Safe to log. */
  redacted: string;
}

export interface StartupErrorDescription {
  /** The outermost error's message. */
  summary: string;
  /** Messages of the nested causes, outermost first, de-duplicated. */
  causes: string[];
  /** An actionable hint when the failure matched a known pattern. */
  hint?: string;
  /** Stack of the innermost error, for unexpected failures. */
  stack?: string;
}

const MAX_CHAIN_DEPTH = 10;

/**
 * Parse a Postgres connection string into a log-safe target description.
 * Returns undefined when it is missing or not a parseable URL.
 */
export function parseDatabaseTarget({
  connectionString,
}: {
  connectionString: string | undefined;
}): DatabaseTarget | undefined {
  if (!connectionString) return undefined;
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    return undefined;
  }
  const port = url.port || "5432";
  const database = url.pathname.replace(/^\//, "");
  const masked = new URL(url.toString());
  if (masked.password) masked.password = "***";
  return {
    host: url.hostname,
    port,
    database,
    redacted: masked.toString(),
  };
}

function readFields(value: unknown): ErrorFields {
  const parsed = errorFieldsSchema.safeParse(value);
  return parsed.success ? parsed.data : {};
}

function messageOf({ value }: { value: unknown }): string {
  if (typeof value === "string") return value;
  const { message, name, code } = readFields(value);
  if (message) return message;
  // Empty message (typical for AggregateError): name the error and its code.
  if (name) return code ? `${name} (${code})` : name;
  return code ?? String(value);
}

/** Indent continuation lines of a multi-line message under its entry. */
function indentContinuation(text: string): string {
  return text.trim().replaceAll("\n", "\n    ");
}

/**
 * Flatten an error into its cause chain, expanding `AggregateError.errors`.
 * Outermost first. Guards against cycles and absurd depth.
 */
function flattenChain({ error }: { error: unknown }): {
  entries: ChainEntry[];
  innermost: unknown;
} {
  const entries: ChainEntry[] = [];
  const seen = new Set<unknown>();
  let innermost: unknown = error;

  const visit = (value: unknown, depth: number) => {
    if (value === undefined || value === null) return;
    if (seen.has(value) || depth > MAX_CHAIN_DEPTH) return;
    seen.add(value);
    innermost = value;
    const fields = readFields(value);
    entries.push({ message: messageOf({ value }), fields });
    for (const inner of fields.errors ?? []) visit(inner, depth + 1);
    if (fields.cause !== undefined) visit(fields.cause, depth + 1);
  };
  visit(error, 0);
  return { entries, innermost };
}

function matchesDatabase({
  fields,
  db,
}: {
  fields: ErrorFields;
  db: DatabaseTarget | undefined;
}): boolean {
  if (!db) return false;
  if (fields.hostname !== undefined) return fields.hostname === db.host;
  if (fields.port !== undefined) return String(fields.port) === db.port;
  return false;
}

const UNREACHABLE_CODES = new Set([
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ECONNRESET",
]);
const DNS_CODES = new Set(["ENOTFOUND", "EAI_AGAIN"]);

function dbLabel({ db }: { db: DatabaseTarget }): string {
  return `PostgreSQL at ${db.host}:${db.port} (DATABASE_URL=${db.redacted})`;
}

/** Hint for one chain entry, or undefined when nothing matched. */
function hintFor({
  entry,
  db,
}: {
  entry: ChainEntry;
  db: DatabaseTarget | undefined;
}): string | undefined {
  const { fields, message } = entry;
  const code = fields.code;
  const isDb = matchesDatabase({ fields, db });

  if (code && DNS_CODES.has(code)) {
    const host = fields.hostname ?? "the configured host";
    return isDb && db
      ? `The database host "${host}" could not be resolved. Check the host name in DATABASE_URL (currently ${db.redacted}). Inside Docker, use the service name (e.g. "postgres"), not "localhost".`
      : `The host "${host}" could not be resolved. Check the host name in your configuration and that DNS / the container network is available.`;
  }

  if (code && UNREACHABLE_CODES.has(code)) {
    const target =
      fields.address && fields.port !== undefined
        ? `${fields.address}:${fields.port}`
        : "the configured address";
    return isDb && db
      ? `Could not connect to ${dbLabel({ db })}. Make sure PostgreSQL is running and reachable from this process. Inside Docker, "localhost" points at the Checkstack container itself - use the database service name instead.`
      : `Could not connect to ${target} (${code}). Make sure the service is running and reachable from this process.`;
  }

  // Postgres server-side errors (pg DatabaseError) carry a SQLSTATE code.
  const dbRef = db ? ` (currently ${db.redacted})` : "";
  switch (code) {
    case "28P01":
    case "28000": {
      return `PostgreSQL rejected the credentials. Check the user name and password in DATABASE_URL${dbRef}.`;
    }
    case "3D000": {
      return `The database${db ? ` "${db.database}"` : ""} does not exist. Create it first or fix the database name in DATABASE_URL${dbRef}.`;
    }
    case "42501": {
      return `The database user lacks the privileges Checkstack needs (it creates schemas and runs migrations). Grant them or use a different user in DATABASE_URL${dbRef}.`;
    }
    case "53300": {
      return "PostgreSQL has no free connection slots (too many connections). Raise max_connections or lower DATABASE_POOL_MAX / DATABASE_LOCK_POOL_MAX across your pods.";
    }
    case "57P03": {
      return "PostgreSQL is still starting up. Checkstack will be restarted; if this persists, check the database server logs.";
    }
  }

  if (/connection timeout|timeout expired/i.test(message)) {
    return `Timed out connecting to ${db ? dbLabel({ db }) : "the database"}. Check that the host is reachable (firewall, network policy) or raise DATABASE_POOL_CONNECTION_TIMEOUT_MS.`;
  }
  if (/does not support SSL/i.test(message)) {
    return `The database server does not support SSL, but the connection requested it. Remove "sslmode=require" (or similar) from DATABASE_URL${dbRef}, or enable SSL on the server.`;
  }
  if (/self[- ]signed certificate|unable to verify the first certificate/i.test(message)) {
    return `The database's TLS certificate could not be verified. Provide the CA certificate or adjust the sslmode in DATABASE_URL${dbRef}.`;
  }
  return undefined;
}

/**
 * Describe a fatal startup error: summary, the full cause chain and, when
 * recognised, an actionable hint. Pure; never throws.
 */
export function describeStartupError({
  error,
  databaseUrl,
}: {
  error: unknown;
  databaseUrl?: string;
}): StartupErrorDescription {
  const db = parseDatabaseTarget({ connectionString: databaseUrl });
  const { entries, innermost } = flattenChain({ error });
  const [first, ...rest] = entries;
  const summary = first?.message || "Unknown startup error";

  const causes: string[] = [];
  for (const { message } of rest) {
    if (message && message !== summary && !causes.includes(message)) {
      causes.push(message);
    }
  }

  // The deepest matching entry is the most specific diagnosis.
  let hint: string | undefined;
  for (const entry of [...entries].toReversed()) {
    hint = hintFor({ entry, db });
    if (hint) break;
  }

  const stack = readFields(innermost).stack || undefined;
  return { summary, causes, hint, stack };
}

/**
 * Render a description as a multi-line, human-readable log message. The stack
 * is only included for unrecognised failures - a known misconfiguration does
 * not need 20 lines of driver internals.
 */
export function formatStartupError({
  description,
}: {
  description: StartupErrorDescription;
}): string {
  // e.g. drizzle's "Failed query: ...\nparams: ..." spans two lines.
  const lines = [indentContinuation(description.summary)];
  for (const cause of description.causes) {
    lines.push(`  Caused by: ${indentContinuation(cause)}`);
  }
  if (description.hint) {
    lines.push(`  Hint: ${description.hint}`);
  } else if (description.stack) {
    lines.push(`  Stack: ${description.stack}`);
  }
  return lines.join("\n");
}
