/**
 * E2E backend launcher.
 *
 * Boots the real Checkstack backend (real better-auth, NOT dev-auth) against an
 * ISOLATED, freshly-reset Postgres database so authenticated UI flows can be
 * driven end-to-end without touching the developer's working database.
 *
 * Why a launcher (vs. inlining env in the Playwright `webServer.command`):
 *  - We must DROP + CREATE the dedicated e2e database *before* the backend runs
 *    its boot-time migrations, and the backend reads `DATABASE_URL` at import
 *    time - so the reset has to happen first.
 *  - It keeps the DB password out of the static config string: we derive the
 *    e2e connection from the `DATABASE_URL` already loaded from `.env`.
 *
 * The backend is started as its OWN process (not `import`ed): it exports a Bun
 * default-export server (`export default { port, fetch }`), which Bun only
 * auto-starts when the module is the entrypoint. Importing it would run init
 * (and its boot-time self-S2S calls) WITHOUT ever opening the HTTP port.
 *
 * Run via: `bun --env-file=<repo>/.env core/e2e/scripts/start-e2e-server.ts`
 */
import { SQL } from "bun";
import path from "node:path";
import { unbuiltPublicRemotes } from "../../../scripts/public-remotes.logic";

const E2E_DB_NAME = process.env.CHECKSTACK_E2E_DB_NAME ?? "checkstack_e2e";
// `CHECKSTACK_E2E_PORT` is the one knob playwright.config.ts reads too.
const PORT = process.env.CHECKSTACK_E2E_PORT ?? process.env.PORT ?? "3100";
const BASE = `http://localhost:${PORT}`;

const repoRoot = path.resolve(import.meta.dir, "..", "..", "..");

function requireDatabaseUrl(): URL {
  const raw = process.env.DATABASE_URL;
  if (!raw) {
    throw new Error(
      "DATABASE_URL is not set - run this launcher with `bun --env-file=<repo>/.env`",
    );
  }
  return new URL(raw);
}

/**
 * Drop and recreate the dedicated e2e database so every run starts from a clean,
 * migration-fresh schema. Connects to the maintenance `postgres` database (you
 * cannot drop the database you are connected to). `WITH (FORCE)` evicts any
 * connections a previous run left open.
 */
async function resetE2eDatabase(dbUrl: URL): Promise<string> {
  const adminUrl = new URL(dbUrl.toString());
  adminUrl.pathname = "/postgres";

  // Only one short-lived connection is needed for the DDL; keep the pool at 1 so
  // the reset never adds to connection pressure.
  const admin = new SQL(adminUrl.toString(), { max: 1 });
  try {
    // Database identifiers cannot be parameterized; the name is a fixed
    // constant (no user input), so interpolating it into DDL is safe here.
    await admin.unsafe(`DROP DATABASE IF EXISTS "${E2E_DB_NAME}" WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE "${E2E_DB_NAME}"`);
  } finally {
    await admin.end();
  }

  const e2eUrl = new URL(dbUrl.toString());
  e2eUrl.pathname = `/${E2E_DB_NAME}`;
  return e2eUrl.toString();
}

// The blocks of a public status page are drawn by remotes that only a build
// makes. Without them every public page would open without its content, and a
// test (or a photo) of one would fail far away from the reason.
const unbuilt = unbuiltPublicRemotes({ root: repoRoot });
if (unbuilt.length > 0) {
  throw new Error(
    `These public remotes are not built: ${unbuilt.join(", ")}. Run \`bun run scripts/build-public-remotes.ts\` first.`,
  );
}

const dbUrl = requireDatabaseUrl();
/** Set by a test that restarts the instance: keep what the last run stored. */
const keepDatabase = process.env.CHECKSTACK_E2E_KEEP_DB === "1";
const e2eDatabaseUrl = keepDatabase
  ? new URL(`/${E2E_DB_NAME}`, dbUrl).toString()
  : await resetE2eDatabase(dbUrl);

console.log(
  `[e2e] ${keepDatabase ? "kept" : "reset"} database "${E2E_DB_NAME}", booting backend on ${BASE}`,
);

// Start the backend as its own entrypoint so Bun's default-export server opens
// the HTTP port. Inherit the parent env (which already carries .env secrets like
// BETTER_AUTH_SECRET / ENCRYPTION_MASTER_KEY) and override the e2e-specific bits.
const backend = Bun.spawn({
  cmd: ["bun", path.join("core", "backend", "src", "index.ts")],
  cwd: repoRoot,
  stdio: ["inherit", "inherit", "inherit"],
  env: {
    ...process.env,
    DATABASE_URL: e2eDatabaseUrl,
    PORT,
    BASE_URL: BASE,
    INTERNAL_URL: BASE,
    // An already-set CHECKSTACK_FRONTEND_DIST wins, so a run can serve its own
    // build without touching (or racing) the shared `core/frontend/dist`.
    CHECKSTACK_FRONTEND_DIST:
      process.env.CHECKSTACK_FRONTEND_DIST ??
      path.join(repoRoot, "core", "frontend", "dist"),
    // CHECKSTACK_DOCS_DIST left unset: backend defaults to the repo docs/dist.
    // No CHECKSTACK_DEV_AUTH: the real auth/session path is exercised.
    // A test instance never reports usage, and pre-answering the choice keeps
    // the first-admin consent dialog from covering the page under test.
    CHECKSTACK_USAGE_REPORTING: "off",
  },
});

// Forward termination from Playwright (which manages this process' lifecycle) to
// the backend child so we don't leak the port between runs.
const stop = () => backend.kill();
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

// Mirror the backend's exit code without `process.exit()` (lint: no-process-exit):
// once the child exits and nothing else keeps the loop alive, the launcher ends
// with this code. Playwright then sees the webServer process exit.
process.exitCode = (await backend.exited) ?? 0;
