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
 *   2. Nothing is configured and the conventional local Postgres
 *      (`localhost:5432`, the docker one from the docs) is reachable: use it.
 *   3. Nothing is configured and nothing is reachable: start an EMBEDDED
 *      Postgres with its data in a project-local directory.
 *
 * `--embedded-db` forces case 3 (and conflicts with a configured URL).
 */
import net from "node:net";
import path from "node:path";
import fs from "node:fs";
import { extractErrorMessage } from "@checkstack/common";

/** The URL the docs' `docker run` one-liner serves. */
export const DEFAULT_LOCAL_DATABASE_URL =
  "postgresql://checkstack:checkstack@localhost:5432/checkstack";

/** Where the embedded Postgres keeps its data, relative to the plugin. */
export const EMBEDDED_DB_RELATIVE_DIR = path.join(".checkstack", "dev-db");

export type DevDatabaseSelection =
  | { kind: "configured"; url: string }
  | { kind: "local"; url: string }
  | { kind: "embedded"; reason: "forced" | "no-local-postgres" }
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

  if (await probe({ url: DEFAULT_LOCAL_DATABASE_URL })) {
    return { kind: "local", url: DEFAULT_LOCAL_DATABASE_URL };
  }
  return { kind: "embedded", reason: "no-local-postgres" };
}

/** TCP probe: does anything accept connections at the URL's host and port? */
export function probeTcp({
  url,
  timeoutMs = 1500,
}: {
  url: string;
  timeoutMs?: number;
}): Promise<boolean> {
  const endpoint = postgresEndpoint({ url });
  if (!endpoint) return Promise.resolve(false);
  return new Promise((resolve) => {
    const socket = net.connect({ host: endpoint.host, port: endpoint.port });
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
    case "local": {
      return {
        url: selection.url,
        description: `local Postgres at ${redactDatabaseUrl({ url: selection.url })} (nothing configured)`,
      };
    }
    case "embedded": {
      const embedded = await startEmbedded({ dataDir });
      const why =
        selection.reason === "forced"
          ? "--embedded-db"
          : "no DATABASE_URL and no Postgres on localhost:5432";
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

const EMBEDDED_USER = "checkstack";
const EMBEDDED_PASSWORD = "checkstack";
const EMBEDDED_DATABASE = "checkstack";

/**
 * Start (and on the first run initialise) a real Postgres 16 in `dataDir`,
 * bound to 127.0.0.1 on a free port. `embedded-postgres` ships the genuine
 * server binaries, so the platform's multi-connection pool, schemas, advisory
 * locks and migrations behave exactly as on the production database.
 *
 * Lazy-imported so a run that uses its own database never loads it.
 */
export async function startEmbeddedPostgres({
  dataDir,
  onLog = () => {},
}: {
  dataDir: string;
  onLog?: (message: string) => void;
}): Promise<EmbeddedPostgresHandle> {
  const { default: EmbeddedPostgres } = await import("embedded-postgres");
  fs.mkdirSync(dataDir, { recursive: true });
  // The directory holds only generated data: keep it out of version control
  // without asking the author to edit their .gitignore.
  const gitignore = path.join(path.dirname(dataDir), ".gitignore");
  if (!fs.existsSync(gitignore)) fs.writeFileSync(gitignore, "*\n");

  const port = await freePort();
  const server = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: EMBEDDED_USER,
    password: EMBEDDED_PASSWORD,
    port,
    persistent: true,
    // The platform package's postinstall (which links shared libraries) is
    // blocked by default under Bun for a dependency's dependency.
    autoRehydrateSymlinks: true,
    postgresFlags: ["-c", "listen_addresses=127.0.0.1"],
    onLog: (message) => onLog(String(message)),
    onError: (message) => onLog(String(message)),
  });

  try {
    if (!fs.existsSync(path.join(dataDir, "PG_VERSION"))) {
      await server.initialise();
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
      `Could not start the embedded Postgres in ${dataDir}: ${extractErrorMessage(error)}`,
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
