/**
 * Pure helpers used by `dev-server.ts`. Extracted into their own module
 * so they're trivially unit-testable without spawning real processes,
 * watching real filesystems, or hitting Postgres.
 *
 * Anything in this file is deterministic given its inputs. Side-effecting
 * code (process spawn, fs.watch, vite startup) lives in dev-server.ts
 * proper.
 */
import path from "node:path";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import {
  DEV_PERSONAS,
  devPersonaSchema,
  installPackageMetadataSchema,
  type DevPersona,
  type InstallPackageMetadata,
} from "@checkstack/common";
import {
  hasBackendPart,
  DEFAULT_DEV_PERSONA,
  DEV_PERSONA_ENV,
} from "@checkstack/common/host";

// ─────────────────────────────────────────────────────────────────────
// Args
// ─────────────────────────────────────────────────────────────────────

export interface DevArgs {
  cwd: string;
  port: number;
  frontendPort: number;
  /**
   * The Postgres URL the author configured (`--db-url` or `DATABASE_URL`).
   * `undefined` means nothing was configured: the dev server then looks for a
   * local Postgres and falls back to an embedded one (see `dev-database.ts`).
   */
  databaseUrl: string | undefined;
  /** `--embedded-db`: always use the embedded Postgres, never a local server. */
  embeddedDb: boolean;
  /** `--db-dir`: where the embedded Postgres keeps its data. */
  dbDir: string | undefined;
  /** `--as <persona>`: who the dev instance runs as (default admin). */
  persona: DevPersona;
  watch: boolean;
  showHelp: boolean;
  /** Problems found while parsing; the CLI prints them and exits. */
  errors: string[];
}

/**
 * Parse the dev command's CLI arguments. Pure: any env-var fallbacks are
 * passed in via `env` so tests can drive them without touching
 * `process.env`.
 */
export function parseDevArgs({
  raw,
  env = process.env,
  cwd = process.cwd(),
}: {
  raw: string[];
  env?: Record<string, string | undefined>;
  cwd?: string;
}): DevArgs {
  const args: DevArgs = {
    cwd,
    port: env.PORT ? Number(env.PORT) : 3000,
    frontendPort: env.FRONTEND_PORT ? Number(env.FRONTEND_PORT) : 5173,
    databaseUrl: env.DATABASE_URL || undefined,
    embeddedDb: false,
    dbDir: undefined,
    persona: DEFAULT_DEV_PERSONA,
    watch: true,
    showHelp: false,
    errors: [],
  };
  const envPersona = env[DEV_PERSONA_ENV];
  if (envPersona) applyPersona({ args, value: envPersona, source: DEV_PERSONA_ENV });
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i];
    switch (a) {
      case "--cwd": {
        args.cwd = path.resolve(raw[++i]);
        break;
      }
      case "--port": {
        args.port = Number(raw[++i]);
        break;
      }
      case "--frontend-port": {
        args.frontendPort = Number(raw[++i]);
        break;
      }
      case "--db-url": {
        args.databaseUrl = raw[++i];
        break;
      }
      case "--embedded-db": {
        args.embeddedDb = true;
        break;
      }
      case "--db-dir": {
        args.dbDir = path.resolve(raw[++i]);
        break;
      }
      case "--as": {
        applyPersona({ args, value: raw[++i], source: "--as" });
        break;
      }
      case "--no-watch": {
        args.watch = false;
        break;
      }
      case "--help":
      case "-h": {
        args.showHelp = true;
        break;
      }
    }
  }
  return args;
}

function applyPersona({
  args,
  value,
  source,
}: {
  args: DevArgs;
  value: string | undefined;
  source: string;
}): void {
  const parsed = devPersonaSchema.safeParse(value);
  if (parsed.success) {
    args.persona = parsed.data;
    return;
  }
  args.errors.push(
    `${source} must be one of ${DEV_PERSONAS.join(", ")} (got "${value ?? ""}").`,
  );
}

// ─────────────────────────────────────────────────────────────────────
// Plugin metadata validation
// ─────────────────────────────────────────────────────────────────────

export type ValidationResult =
  | { ok: true; metadata: InstallPackageMetadata }
  | { ok: false; missingPackageJson: true }
  | { ok: false; issues: string[] };

/**
 * Validate the plugin author's `package.json` against the install-time
 * schema. The dev server runs the same boot code path as production, so
 * it must accept the same metadata that `plugin-pack` produces.
 *
 * The `readFile` injection makes this trivially unit-testable.
 */
export function validatePluginPackageJson({
  cwd,
  readFile = (p) => fs.readFileSync(p, "utf8"),
  exists = (p) => fs.existsSync(p),
}: {
  cwd: string;
  readFile?: (p: string) => string;
  exists?: (p: string) => boolean;
}): ValidationResult {
  const pkgJsonPath = path.join(cwd, "package.json");
  if (!exists(pkgJsonPath)) {
    return { ok: false, missingPackageJson: true };
  }
  const raw = JSON.parse(readFile(pkgJsonPath)) as unknown;
  const result = installPackageMetadataSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues.map(
      (issue) => `${issue.path.join(".")}: ${issue.message}`,
    );
    return { ok: false, issues };
  }
  return { ok: true, metadata: result.data };
}

// ─────────────────────────────────────────────────────────────────────
// Backend entry resolution
// ─────────────────────────────────────────────────────────────────────

/**
 * Locate `@checkstack/backend`'s main entry: from the plugin's `node_modules`
 * (a version it pins itself wins), else from this package, which depends on it.
 *
 * Returns `undefined` when the package can't be resolved at all
 * (probably means `bun install` hasn't run yet).
 */
export function resolveBackendEntry({
  fromCwd,
  fallbackDir,
  resolveFrom,
  readFile = (p) => fs.readFileSync(p, "utf8"),
}: {
  fromCwd: string;
  /** This package's directory (its own `@checkstack/backend` dependency). */
  fallbackDir: string;
  /** Optional injection point for tests. Defaults to Node's `createRequire`. */
  resolveFrom?: (from: string, request: string) => string | undefined;
  readFile?: (p: string) => string;
}): string | undefined {
  const resolver =
    resolveFrom ??
    ((from: string, request: string): string | undefined => {
      try {
        return createRequire(from).resolve(request);
      } catch {
        return undefined;
      }
    });
  const request = "@checkstack/backend/package.json";
  const pkgJsonPath =
    resolver(path.join(fromCwd, "package.json"), request) ??
    resolver(path.join(fallbackDir, "package.json"), request);
  if (!pkgJsonPath) return undefined;
  let pkg: { main?: string };
  try {
    pkg = JSON.parse(readFile(pkgJsonPath)) as { main?: string };
  } catch {
    return undefined;
  }
  const main = pkg.main ?? "src/index.ts";
  return path.join(path.dirname(pkgJsonPath), main);
}

// ─────────────────────────────────────────────────────────────────────
// Which package the dev server runs
// ─────────────────────────────────────────────────────────────────────

/**
 * The package the dev server runs for a start directory.
 *
 * A plugin of the three-package form has ONE primary, the package whose
 * `checkstack.bundle` lists the others; it is what an instance installs. Run
 * from `widget-frontend` or `widget-common`, the dev server therefore runs the
 * neighbour that bundles it, so the page has its API. Any other package runs
 * itself.
 */
export function resolveDevTarget({
  cwd,
  siblingDirs = listSiblingDirs({ cwd }),
  readFile = (p) => fs.readFileSync(p, "utf8"),
}: {
  cwd: string;
  siblingDirs?: readonly string[];
  readFile?: (p: string) => string;
}): string {
  const read = (dir: string) => {
    try {
      return JSON.parse(readFile(path.join(dir, "package.json"))) as {
        name?: string;
        checkstack?: { type?: string; bundle?: unknown };
      };
    } catch {
      return;
    }
  };
  const pkg = read(cwd);
  const type = pkg?.checkstack?.type;
  if (!pkg?.name || !type || hasBackendPart({ type })) return cwd;
  for (const dir of siblingDirs) {
    const bundle = read(dir)?.checkstack?.bundle;
    if (Array.isArray(bundle) && bundle.includes(pkg.name)) return dir;
  }
  return cwd;
}

function listSiblingDirs({ cwd }: { cwd: string }): string[] {
  const parent = path.dirname(cwd);
  try {
    return fs
      .readdirSync(parent, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(parent, entry.name))
      .filter((dir) => dir !== cwd);
  } catch {
    return [];
  }
}

// ─────────────────────────────────────────────────────────────────────
// Development encryption key
// ─────────────────────────────────────────────────────────────────────

/** Where the generated development encryption key lives, relative to the plugin. */
export const DEV_KEY_RELATIVE_PATH = path.join(".checkstack", "dev-key");

/** What `ENCRYPTION_MASTER_KEY` must look like: 32 bytes in hex. */
const MASTER_KEY = /^[0-9a-f]{64}$/i;

/**
 * The encryption key of the dev instance, created once and kept next to the
 * dev database: secrets stored on one run must still decrypt on the next. A
 * configured `ENCRYPTION_MASTER_KEY` never reaches this function.
 */
export function readOrCreateDevKey({ file }: { file: string }): string {
  if (fs.existsSync(file)) {
    const stored = fs.readFileSync(file, "utf8").trim();
    if (MASTER_KEY.test(stored)) return stored;
    throw new Error(
      `${file} does not hold a valid development encryption key (64 hex characters). Restore it, or delete it together with the dev database, whose stored secrets need it.`,
    );
  }
  const key = randomBytes(32).toString("hex");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  ignoreGeneratedDir({ dir: path.dirname(file) });
  fs.writeFileSync(file, `${key}\n`, { mode: 0o600 });
  return key;
}

/**
 * Keep a generated directory (`.checkstack`) out of version control without
 * asking the author to edit their `.gitignore`.
 */
export function ignoreGeneratedDir({ dir }: { dir: string }): void {
  const gitignore = path.join(dir, ".gitignore");
  if (!fs.existsSync(gitignore)) fs.writeFileSync(gitignore, "*\n");
}

// ─────────────────────────────────────────────────────────────────────
// Child-process env construction
// ─────────────────────────────────────────────────────────────────────

/**
 * Build the env block for the backend child process. Wraps the dev-mode
 * env vars + sensible defaults for required production env (DB URL,
 * AUTH_SECRET, …). Inputs are explicit so the test can verify the env
 * var shape without spawning anything.
 */
export function buildBackendChildEnv({
  args,
  databaseUrl,
  parentEnv,
  extraPluginPaths,
  devKey,
}: {
  args: DevArgs;
  /** The Postgres URL chosen by `selectDevDatabase` (configured or embedded). */
  databaseUrl: string;
  parentEnv: Record<string, string | undefined>;
  extraPluginPaths: string[];
  /** Supplies the generated key; called only when no key is configured. */
  devKey: () => string;
}): Record<string, string | undefined> {
  return {
    ...parentEnv,
    CHECKSTACK_DEV_PLUGIN_PATH: args.cwd,
    CHECKSTACK_DEV_EXTRA_PLUGIN_PATHS: JSON.stringify(extraPluginPaths),
    CHECKSTACK_DEV_AUTH: "true",
    [DEV_PERSONA_ENV]: args.persona,
    PORT: String(args.port),
    DATABASE_URL: databaseUrl,
    // The origin the user opens (CORS and the auth trusted origin are derived
    // from it): the Vite frontend's, not the backend's.
    BASE_URL: parentEnv.BASE_URL ?? `http://localhost:${args.frontendPort}`,
    // Backend-to-backend calls (the platform's RPC client, which the auth
    // path of every non-admin persona uses) default to port 3000. Point them
    // at THIS instance so `--port` works and another instance is never hit.
    INTERNAL_URL: parentEnv.INTERNAL_URL ?? `http://localhost:${args.port}`,
    AUTH_SECRET: parentEnv.AUTH_SECRET ?? "checkstack-dev-secret",
    // The auth plugin (always co-loaded, it authorizes the dev personas)
    // refuses to start without its signing secret. A dev-only constant, long
    // enough to pass the platform's length check; a real value in the parent
    // env wins.
    BETTER_AUTH_SECRET:
      parentEnv.BETTER_AUTH_SECRET ??
      "checkstack-dev-better-auth-secret-not-for-production",
    // A development instance is nobody's installation: it reports nothing and
    // does not ask on the first page.
    CHECKSTACK_USAGE_REPORTING: parentEnv.CHECKSTACK_USAGE_REPORTING ?? "off",
    ENCRYPTION_MASTER_KEY: parentEnv.ENCRYPTION_MASTER_KEY || devKey(),
    NODE_ENV: parentEnv.NODE_ENV ?? "development",
  };
}

// ─────────────────────────────────────────────────────────────────────
// Watcher debouncer
// ─────────────────────────────────────────────────────────────────────

/**
 * The directories whose changes restart the backend: the sources and the
 * migrations of the plugin and of the packages it bundles (`widget-common` for
 * `widget-backend`), which live next to it.
 */
export function watchedDirs({
  pluginDir,
  bundle = [],
  siblingDirs = listSiblingDirs({ cwd: pluginDir }),
  readFile = (p) => fs.readFileSync(p, "utf8"),
  exists = (p) => fs.existsSync(p),
}: {
  pluginDir: string;
  bundle?: readonly string[];
  siblingDirs?: readonly string[];
  readFile?: (p: string) => string;
  exists?: (p: string) => boolean;
}): string[] {
  const packages = [pluginDir];
  for (const dir of siblingDirs) {
    const file = path.join(dir, "package.json");
    if (!exists(file)) continue;
    const pkg = JSON.parse(readFile(file)) as {
      name?: string;
      checkstack?: { type?: string };
    };
    // A frontend-only package never runs in the backend; Vite watches it.
    if (pkg.checkstack?.type === "frontend") continue;
    if (pkg.name && bundle.includes(pkg.name)) packages.push(dir);
  }
  return packages
    .flatMap((dir) => [path.join(dir, "src"), path.join(dir, "drizzle")])
    .filter((dir) => exists(dir));
}

/**
 * Whether a changed file (relative to a watched directory) is part of what the
 * backend runs. Skipped:
 *
 * - editor temp/swap files and dotfiles, which fire on every save in Vim, VS
 *   Code and IntelliJ and would restart the backend twice per edit;
 * - tests, which the backend never loads;
 * - the frontend part of a single-package plugin (`src/frontend`), which Vite
 *   hot-reloads in the browser on its own.
 */
export function restartsBackend({ filename }: { filename: string }): boolean {
  const relative = filename.replaceAll("\\", "/");
  const base = relative.split("/").at(-1) ?? relative;
  if (base.endsWith("~") || base.startsWith(".")) return false;
  if (/\.(?:test|spec|e2e)\.[cm]?[jt]sx?$/.test(base)) return false;
  return !relative.startsWith("frontend/");
}

/**
 * Tiny event coalescer — multiple file events within the debounce window
 * trigger a single `onTrigger` call. Editors fire several events per
 * save (write a temp file, rename, touch metadata); we want one restart.
 *
 * Returns a function that consumers call once per filesystem event; files the
 * backend does not run are ignored (see {@link restartsBackend}).
 *
 * The `setTimer`/`clearTimer` pair is injectable so tests can drive the
 * timer synchronously without sleeping.
 */
export interface DebouncedWatcher {
  feed(filename: string | undefined): void;
}

export function createDebouncedWatcher({
  onTrigger,
  delayMs = 150,
  setTimer = (fn, ms) => setTimeout(fn, ms) as unknown as TimerHandle,
  clearTimer = (h: TimerHandle) => clearTimeout(h as unknown as Parameters<typeof clearTimeout>[0]),
}: {
  onTrigger: () => void;
  delayMs?: number;
  setTimer?: (fn: () => void, ms: number) => TimerHandle;
  clearTimer?: (h: TimerHandle) => void;
}): DebouncedWatcher {
  let pending: TimerHandle | undefined;
  return {
    feed(filename) {
      if (!filename) return;
      if (!restartsBackend({ filename })) return;
      if (pending !== undefined) clearTimer(pending);
      pending = setTimer(() => {
        pending = undefined;
        onTrigger();
      }, delayMs);
    },
  };
}

// Opaque timer handle — `setTimeout`/`clearTimeout` differ in shape
// between Node, Bun, and the browser. We don't care about the runtime
// type, only that it round-trips through `setTimer`/`clearTimer`.
export type TimerHandle = unknown;
