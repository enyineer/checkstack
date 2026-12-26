/**
 * Which Postgres the dev server runs against.
 *
 * The decision is a pure function (`selectDevDatabase`) so the three cases are
 * unit-testable without a network:
 *
 *   1. A database is CONFIGURED (`--db-url` or `DATABASE_URL`): use it. If it
 *      is unreachable that is an ERROR. A configured database is never
 *      silently swapped for another one, because the author asked for that
 *      exact data.
 *   2. Nothing is configured: start an EMBEDDED Postgres with its data in a
 *      project-local directory.
 *
 * There is deliberately NO "use whatever answers on localhost:5432" step: a
 * Postgres there may be the main Checkstack dev database or another
 * project's, and the dev server migrates and seeds personas into the
 * database it runs against. Point it at a local Postgres explicitly with
 * `--db-url` / `DATABASE_URL`.
 *
 * `--embedded-db` makes the choice explicit (and conflicts with a configured
 * URL).
 */
import net from "node:net";
import path from "node:path";
import fs from "node:fs";
import { createRequire } from "node:module";
import { extractErrorMessage } from "@checkstack/common";
import { ignoreGeneratedDir } from "./dev-internals";

/** Where the embedded Postgres keeps its data, relative to the plugin. */
export const EMBEDDED_DB_RELATIVE_DIR = path.join(".checkstack", "dev-db");

export type DevDatabaseSelection =
  | { kind: "configured"; url: string }
  | { kind: "embedded"; reason: "forced" | "not-configured" }
  | { kind: "error"; message: string };

/** Host and port of a Postgres URL, or `undefined` when it does not parse. */
export function postgresEndpoint({
  url,
}: {
  url: string;
}): { host: string; port: number } | undefined {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
      return undefined;
    }
    return {
      host: parsed.hostname || "localhost",
      port: parsed.port ? Number(parsed.port) : 5432,
    };
  } catch {
    return undefined;
  }
}

/** The URL with the password hidden, safe to print. */
export function redactDatabaseUrl({ url }: { url: string }): string {
  try {
    const parsed = new URL(url);
    if (parsed.password) parsed.password = "***";
    return parsed.toString();
  } catch {
    return "<unparseable database url>";
  }
}

export async function selectDevDatabase({
  configuredUrl,
  forceEmbedded,
  probe,
}: {
  /** `--db-url` or `DATABASE_URL`, when set. */
  configuredUrl: string | undefined;
  forceEmbedded: boolean;
  /** Whether a Postgres accepts connections at this URL. */
  probe: (args: { url: string }) => Promise<boolean>;
}): Promise<DevDatabaseSelection> {
  if (forceEmbedded) {
    if (configuredUrl) {
      return {
        kind: "error",
        message:
          "--embedded-db cannot be combined with --db-url or DATABASE_URL. Remove one of them.",
      };
    }
    return { kind: "embedded", reason: "forced" };
  }

  if (configuredUrl) {
    if (!postgresEndpoint({ url: configuredUrl })) {
      return {
        kind: "error",
        message: `The configured database URL is not a postgres:// or postgresql:// URL: ${redactDatabaseUrl({ url: configuredUrl })}`,
      };
    }
    if (await probe({ url: configuredUrl })) {
      return { kind: "configured", url: configuredUrl };
    }
    return {
      kind: "error",
      message: `The configured Postgres at ${redactDatabaseUrl({ url: configuredUrl })} is not reachable. Start it, fix the URL, or unset --db-url / DATABASE_URL to let the dev server use an embedded Postgres.`,
    };
  }

  return { kind: "embedded", reason: "not-configured" };
}

/** Whether anything accepts TCP connections on `host:port`. */
export function probePort({
  host = "localhost",
  port,
  timeoutMs = 1500,
}: {
  host?: string;
  port: number;
  timeoutMs?: number;
}): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const finish = (reachable: boolean) => {
      socket.destroy();
      resolve(reachable);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

/** TCP probe: does anything accept connections at the URL's host and port? */
export function probeTcp({
  url,
  timeoutMs,
}: {
  url: string;
  timeoutMs?: number;
}): Promise<boolean> {
  const endpoint = postgresEndpoint({ url });
  if (!endpoint) return Promise.resolve(false);
  return probePort({ ...endpoint, timeoutMs });
}

export interface EmbeddedPostgresHandle {
  url: string;
  dataDir: string;
  stop(): Promise<void>;
}

export interface ResolvedDevDatabase {
  url: string;
  /** One line for the console: where the data is. */
  description: string;
  /** Present only for an embedded Postgres; stop it on shutdown. */
  embedded?: EmbeddedPostgresHandle;
}

/**
 * Turn a selection into a URL, starting the embedded Postgres when needed.
 * Throws a plain `Error` for the error selection and when the embedded
 * Postgres cannot start, so the caller prints one clear message and exits.
 */
export async function resolveDevDatabase({
  selection,
  dataDir,
  startEmbedded,
}: {
  selection: DevDatabaseSelection;
  dataDir: string;
  startEmbedded: (args: { dataDir: string }) => Promise<EmbeddedPostgresHandle>;
}): Promise<ResolvedDevDatabase> {
  switch (selection.kind) {
    case "error": {
      throw new Error(selection.message);
    }
    case "configured": {
      return {
        url: selection.url,
        description: `Postgres at ${redactDatabaseUrl({ url: selection.url })}`,
      };
    }
    case "embedded": {
      const embedded = await startEmbedded({ dataDir });
      const why =
        selection.reason === "forced"
          ? "--embedded-db"
          : "no --db-url or DATABASE_URL configured";
      return {
        url: embedded.url,
        embedded,
        description: `embedded Postgres (${why}), data in ${embedded.dataDir}`,
      };
    }
  }
}

/** The OS-assigned free TCP port. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (address && typeof address === "object") resolve(address.port);
        else reject(new Error("could not allocate a free port"));
      });
    });
  });
}

/**
 * UTC, as in production containers: a `timestamp` column's `defaultNow()` is
 * the server's local time, so on a laptop it would be hours apart from the
 * dates the platform writes.
 */
export const EMBEDDED_POSTGRES_FLAGS: string[] = [
  "-c",
  "listen_addresses=127.0.0.1",
  "-c",
  "timezone=UTC",
  "-c",
  "log_timezone=UTC",
];

const EMBEDDED_USER = "checkstack";
const EMBEDDED_PASSWORD = "checkstack";
const EMBEDDED_DATABASE = "checkstack";

/** The last lines Postgres wrote, kept to explain a failed start. */
function createLogTail({ limit = 8 }: { limit?: number } = {}) {
  let lines: string[] = [];
  return {
    push: (message: string) => {
      lines = [...lines, ...message.split("\n")]
        .filter((line) => line.trim() !== "")
        .slice(-limit);
    },
    text: () => lines.map((line) => `  ${line}`).join("\n"),
  };
}

/**
 * Start (and on the first run initialize) a real Postgres 16 in `dataDir`,
 * bound to 127.0.0.1 on a free port. `embedded-postgres` ships the genuine
 * server binaries, so the platform's multi-connection pool, schemas, advisory
 * locks and migrations behave exactly as on the production database.
 *
 * What Postgres prints is shown only when it fails to start.
 *
 * Lazy-imported so a run that uses its own database never loads it.
 */
export async function startEmbeddedPostgres({
  dataDir,
}: {
  dataDir: string;
}): Promise<EmbeddedPostgresHandle> {
  const { default: EmbeddedPostgres } = await import("embedded-postgres");
  fs.mkdirSync(path.dirname(dataDir), { recursive: true });
  ignoreGeneratedDir({ dir: path.dirname(dataDir) });

  const port = await freePort();
  const log = createLogTail();
  const create = ({ databaseDir }: { databaseDir: string }) =>
    new EmbeddedPostgres({
      databaseDir,
      user: EMBEDDED_USER,
      password: EMBEDDED_PASSWORD,
      port,
      persistent: true,
      // The platform package's postinstall (which links shared libraries) is
      // blocked by default under Bun for a dependency's dependency.
      autoRehydrateSymlinks: true,
      postgresFlags: EMBEDDED_POSTGRES_FLAGS,
      onLog: (message) => log.push(String(message)),
      onError: (message) => log.push(String(message)),
    });
  const server = create({ databaseDir: dataDir });

  try {
    if (!fs.existsSync(path.join(dataDir, "PG_VERSION"))) {
      // Initialize next to the final place and move it there when complete: a
      // first run stopped half-way must not leave a directory that looks ready.
      const staging = `${dataDir}.init`;
      fs.rmSync(staging, { recursive: true, force: true });
      await create({ databaseDir: staging }).initialise();
      fs.rmSync(dataDir, { recursive: true, force: true });
      fs.renameSync(staging, dataDir);
    }
    await server.start();
    try {
      await server.createDatabase(EMBEDDED_DATABASE);
    } catch (error) {
      // Created on a previous run: the data directory is reused.
      if (!/already exists/i.test(extractErrorMessage(error))) throw error;
    }
  } catch (error) {
    throw new Error(
      describeEmbeddedFailure({
        dataDir,
        reason: extractErrorMessage(error, "Postgres stopped during startup"),
        log: log.text(),
      }),
    );
  }

  let stopping: Promise<void> | undefined;
  return {
    url: `postgresql://${EMBEDDED_USER}:${EMBEDDED_PASSWORD}@127.0.0.1:${port}/${EMBEDDED_DATABASE}`,
    dataDir,
    // Idempotent: a signal handler and the normal exit path both stop it, and
    // the second caller must wait for the first (not return early and let the
    // process exit while Postgres is still shutting down).
    stop: () => (stopping ??= server.stop()),
  };
}

/** Why the embedded Postgres did not start, with what to do about it. */
export function describeEmbeddedFailure({
  dataDir,
  reason,
  log,
}: {
  dataDir: string;
  reason: string;
  log: string;
}): string {
  const inUse = /lock file .* already exists|is another postmaster/i.test(log);
  const hint = inUse
    ? `Another dev server already uses this directory. Stop it, or start this one with --db-dir <another directory>.`
    : `Delete ${dataDir} to start with an empty database, or pass --db-url to use your own Postgres.`;
  return [
    `Could not start the embedded Postgres in ${dataDir}: ${reason}`,
    ...(log ? [log] : []),
    hint,
  ].join("\n");
}

/**
 * End the process. `embedded-postgres` installs an exit hook that prints a
 * "SYNCHRONOUS TERMINATION NOTICE" on a plain `process.exit()`; its own
 * `gracefulExit` ends the process the way the hook expects.
 */
export async function exitDevProcess({ code }: { code: number }): Promise<void> {
  try {
    const require = createRequire(import.meta.resolve("embedded-postgres"));
    const { gracefulExit } = (await import(require.resolve("exit-hook"))) as {
      gracefulExit: (signal?: number) => void;
    };
    // `gracefulExit(n)` means "signal n"; the exit code is read from here.
    process.exitCode = code;
    gracefulExit();
  } catch {
    // eslint-disable-next-line unicorn/no-process-exit -- the end of the CLI, when embedded-postgres is not installed
    process.exit(code);
  }
}
