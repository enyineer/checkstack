#!/usr/bin/env bun
/**
 * `checkstack-dev`: the local Checkstack dev server for plugin authors.
 *
 * Runs the platform a real instance has, with the plugin in the current
 * directory loaded into it:
 *
 *   - the production backend entry (`@checkstack/backend`) as a child process.
 *     CHECKSTACK_DEV_PLUGIN_PATH names the plugin, and
 *     CHECKSTACK_DEV_EXTRA_PLUGIN_PATHS (a JSON array) the platform plugins
 *     loaded next to it instead of filesystem discovery (see
 *     `dev-deps-resolver.ts`);
 *   - the production app under Vite (see `dev-frontend.ts`).
 *
 * CHECKSTACK_DEV_AUTH=true bypasses login. Which identity a request runs as is
 * a PERSONA (`--as admin|editor|viewer|guest`, default admin): admin is granted
 * every access rule, the others are real seeded users (or the anonymous caller)
 * authorized by the production auth path.
 *
 * The database is the one you configured (`--db-url` / `DATABASE_URL`, an error
 * if unreachable) or, when none is configured, an embedded Postgres in
 * `.checkstack/dev-db` (see `dev-database.ts`).
 *
 * On every save of a file the backend runs, the child is replaced. A backend
 * that stops with an error (a syntax error on save) does not end the dev
 * server: it waits for the next save.
 *
 * Pure logic lives in `dev-internals.ts`, lifecycle in `dev-lifecycle.ts`. This
 * file only wires real adapters to those building blocks.
 */
import path from "node:path";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { extractErrorMessage } from "@checkstack/common";
import { createBackendStatus } from "./dev-backend-gate";
import {
  DEV_SERVER_PACKAGE_DIR,
  resolveDevBackendPlugins,
} from "./dev-deps-resolver";
import { startFrontendDevServer } from "./dev-frontend";
import {
  buildBackendChildEnv,
  createDebouncedWatcher,
  DEV_KEY_RELATIVE_PATH,
  parseDevArgs,
  readOrCreateDevKey,
  resolveBackendEntry,
  resolveDevTarget,
  validatePluginPackageJson,
  watchedDirs,
} from "./dev-internals";
import { createBackendLifecycle, nodeSpawner } from "./dev-lifecycle";
import {
  EMBEDDED_DB_RELATIVE_DIR,
  exitDevProcess,
  probePort,
  probeTcp,
  resolveDevDatabase,
  selectDevDatabase,
  startEmbeddedPostgres,
} from "./dev-database";
import { DEV_PERSONAS } from "@checkstack/common";
import { DEV_PERSONA_DESCRIPTIONS } from "@checkstack/common/host";

export async function runDevServer(rawArgs: string[]): Promise<number> {
  const args = parseDevArgs({ raw: rawArgs });
  if (args.showHelp) {
    printHelp();
    return 0;
  }

  if (args.errors.length > 0) {
    for (const message of args.errors) console.error(`❌ ${message}`);
    return 1;
  }

  // 1. Validate package.json. From `widget-frontend` or `widget-common`, run
  // the package that bundles them.
  const target = resolveDevTarget({ cwd: args.cwd });
  if (target !== args.cwd) {
    console.log(`↪ Running ${path.basename(target)}, which bundles this package`);
    args.cwd = target;
  }
  const validation = validatePluginPackageJson({ cwd: args.cwd });
  if (!validation.ok) {
    if ("missingPackageJson" in validation) {
      console.error(
        `❌ No package.json found at ${args.cwd}. Run from a plugin's repo root.`,
      );
    } else {
      console.error(
        "❌ Plugin package.json failed install-time validation. The dev server boots the same code path as production, so the metadata must match what `plugin-pack` would accept:",
      );
      for (const issue of validation.issues) {
        console.error(`   - ${issue}`);
      }
    }
    return 1;
  }
  const pkg = validation.metadata;
  console.log(
    `🛠 Booting Checkstack dev server for ${pkg.name}@${pkg.version} (${pkg.checkstack.type})`,
  );

  // 2. Resolve @checkstack/backend entry
  const backendEntry = resolveBackendEntry({
    fromCwd: args.cwd,
    fallbackDir: DEV_SERVER_PACKAGE_DIR,
  });
  if (!backendEntry) {
    console.error(
      "❌ Could not find @checkstack/backend, which @checkstack/dev-server depends on. Run `bun install`.",
    );
    return 1;
  }

  // Another instance on the backend port would answer in our backend's place.
  if (await probePort({ port: args.port })) {
    console.error(
      `❌ Port ${args.port} is already in use. Stop what uses it, or pass another one: --port ${args.port + 1}`,
    );
    return 1;
  }

  // 3. The platform plugins loaded next to the plugin.
  const { plugins, missingHosts, missingPlatform } = resolveDevBackendPlugins({
    pluginDir: args.cwd,
  });
  if (missingPlatform.length > 0) {
    console.error(
      `❌ These platform packages, which @checkstack/dev-server depends on, are not installed: ${missingPlatform.join(", ")}. Run \`bun install\`.`,
    );
    return 1;
  }
  console.log(`📦 Loading the platform (${plugins.length} plugins) next to it`);
  for (const { contract, owner } of missingHosts) {
    console.warn(
      `⚠ ${pkg.name} depends on ${contract}, but the plugin that owns it is not installed: what you contribute to it goes nowhere. Install it for development: bun add -d ${owner}`,
    );
  }

  // 4. Pick the database (configured, local, or embedded) and build the
  // child env. A configured but unreachable database is an error, never a
  // silent fallback.
  let database: Awaited<ReturnType<typeof resolveDevDatabase>>;
  try {
    const selection = await selectDevDatabase({
      configuredUrl: args.databaseUrl,
      forceEmbedded: args.embeddedDb,
      probe: ({ url }) => probeTcp({ url }),
    });
    database = await resolveDevDatabase({
      selection,
      dataDir: args.dbDir ?? path.join(args.cwd, EMBEDDED_DB_RELATIVE_DIR),
      startEmbedded: ({ dataDir }) =>
        startEmbeddedPostgres({ dataDir }),
    });
  } catch (error) {
    console.error(`❌ ${extractErrorMessage(error)}`);
    return 1;
  }
  console.log(`🗄 Database: ${database.description}`);
  console.log(`👤 Persona: ${args.persona} (${DEV_PERSONA_DESCRIPTIONS[args.persona]})`);
  const childEnv = buildBackendChildEnv({
    args,
    databaseUrl: database.url,
    parentEnv: process.env,
    extraPluginPaths: plugins.map((plugin) => plugin.modulePath),
    devKey: () =>
      readOrCreateDevKey({ file: path.join(args.cwd, DEV_KEY_RELATIVE_PATH) }),
  });

  // 5. Wire the backend lifecycle (spawn → restart → shutdown)
  let exitCode: number | null = 0;
  let shutdownResolve!: (code: number) => void;
  const shutdownPromise = new Promise<number>((resolve) => {
    shutdownResolve = resolve;
  });
  const backendUrl = `http://localhost:${args.port}`;
  const appUrl = `http://localhost:${args.frontendPort}`;
  const status = createBackendStatus();
  // Counts starts and restarts, so a readiness poll of a replaced process
  // never reports for its successor.
  let generation = 0;
  const lifecycle = createBackendLifecycle({
    spawnArgs: {
      command: "bun",
      args: ["run", backendEntry],
      env: childEnv,
    },
    spawner: nodeSpawner({ spawnFn: spawn }),
    hooks: {
      onSpawn: () => {
        status.set("starting");
        const own = ++generation;
        void waitForReady({
          backendUrl,
          isCurrent: () => own === generation && status.get() === "starting",
        }).then((ready) => {
          if (!ready) return;
          status.set("ready");
          console.log(`✅ Ready: ${appUrl}`);
        });
      },
      onNaturalExit: (code) => {
        status.set("down");
        if (args.watch && code !== 0) {
          console.error(
            "❌ The backend stopped because of the error above. Fix it and save: it starts again by itself. (Ctrl+C ends the dev server.)",
          );
          return;
        }
        exitCode = code;
        shutdownResolve(code ?? 0);
      },
    },
  });

  // 6. Watcher (debounced) → restart
  if (args.watch) {
    const watcher = createDebouncedWatcher({
      onTrigger: () => {
        // Requests wait from here on, not only once the new process is up.
        generation += 1;
        status.set("starting");
        lifecycle.restart();
      },
    });
    const dirs = watchedDirs({ pluginDir: args.cwd, bundle: pkg.checkstack.bundle });
    for (const dir of dirs) {
      fs.watch(dir, { recursive: true }, (_event, filename) => {
        watcher.feed(filename ?? undefined);
      });
    }
    console.log(
      `👀 Watching ${dirs.map((dir) => path.relative(process.cwd(), dir) || ".").join(", ")}`,
    );
  }

  // 7. Boot the backend, and the app (Vite) next to it.
  lifecycle.start();
  let viteServer: Awaited<ReturnType<typeof startFrontendDevServer>> | undefined;
  try {
    viteServer = await startFrontendDevServer({
      pluginCwd: args.cwd,
      port: args.frontendPort,
      backendUrl,
      persona: args.persona,
      dependencies: plugins.flatMap((plugin) => plugin.frontend ?? []),
      backendStatus: status,
    });
  } catch (error) {
    console.error(
      `❌ The app could not start on ${appUrl}: ${extractErrorMessage(error)}`,
    );
    lifecycle.shutdown("SIGTERM");
    await database.embedded?.stop().catch(() => {});
    return 1;
  }

  // 8. Signal forwarding
  const onSignal = (signal: NodeJS.Signals) => {
    lifecycle.shutdown(signal);
    void viteServer?.close();
    // Give the embedded Postgres time to shut down cleanly (it then needs no
    // crash recovery on the next start); never hang the exit on it.
    const stopped = database.embedded?.stop().catch(() => {}) ?? Promise.resolve();
    void Promise.race([
      Promise.all([stopped, new Promise((resolve) => setTimeout(resolve, 200))]),
      new Promise((resolve) => setTimeout(resolve, 5000)),
    ]).then(() => exitDevProcess({ code: exitCode ?? 0 }));
  };
  process.on("SIGINT", () => onSignal("SIGINT"));
  process.on("SIGTERM", () => onSignal("SIGTERM"));

  try {
    return await shutdownPromise;
  } finally {
    // The backend exited on its own (a crash, or Ctrl+C reached it first):
    // never leave the embedded Postgres running behind us.
    await database.embedded?.stop().catch(() => {});
    void viteServer?.close();
  }
}

/**
 * Poll the backend's readiness probe until it answers 200. Resolves `false`
 * when the backend stopped or was replaced meanwhile.
 */
async function waitForReady({
  backendUrl,
  isCurrent,
}: {
  backendUrl: string;
  /** Whether the process this poll was started for is still the starting one. */
  isCurrent: () => boolean;
}): Promise<boolean> {
  while (isCurrent()) {
    try {
      const response = await fetch(`${backendUrl}/.checkstack/ready`);
      await response.body?.cancel();
      if (response.ok) return isCurrent();
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return false;
}

function printHelp(): void {
  console.log(String.raw`Usage: checkstack-dev [options]

Spins up a local Checkstack dev server with the current directory's
plugin loaded into it. Same boot code as production — the only differences are:
  * filesystem discovery is skipped: the platform's own plugins load from this
    package's dependencies, yours from its sources
  * a dev auth replaces login: the default persona (admin) is granted
    every access rule; --as editor|viewer|guest runs as a real seeded user
    or anonymously, authorized by the production auth path
  * the backend restarts when you save a file it runs, and the page hot-reloads

This binary ships in the @checkstack/dev-server package. Add it as a
devDependency and wire "dev": "checkstack-dev" in your package.json, or
run it directly via: bunx @checkstack/dev-server

Options:
  --cwd <dir>             Plugin directory (default: process.cwd())
  --port <num>            Backend HTTP port (default: 3000 or $PORT)
  --frontend-port <num>   Port of the page you open (default: 5173 or $FRONTEND_PORT)
  --as <persona>          Who to run as: ${DEV_PERSONAS.join(" | ")} (default: admin,
                          or $CHECKSTACK_DEV_PERSONA). Switch live with the
                          badge in the bottom-left corner of the page.
                            admin   ${DEV_PERSONA_DESCRIPTIONS.admin}
                            editor  ${DEV_PERSONA_DESCRIPTIONS.editor}
                            viewer  ${DEV_PERSONA_DESCRIPTIONS.viewer}
                            guest   ${DEV_PERSONA_DESCRIPTIONS.guest}
  --db-url <url>          Postgres URL (default: $DATABASE_URL). If it is set
                          and unreachable the dev server exits with an error.
  --embedded-db           Always use the embedded Postgres (conflicts with
                          --db-url / DATABASE_URL).
  --db-dir <dir>          Where the embedded Postgres keeps its data
                          (default: ./.checkstack/dev-db).
  --no-watch              Disable file watching / auto-restart
  --help, -h              Show this message

Database: with no --db-url / DATABASE_URL the dev server starts an
embedded Postgres 16 with its data in ./.checkstack/dev-db (git-ignored).
Nothing to install. Secrets stored in it are encrypted with a key generated in
./.checkstack/dev-key; set ENCRYPTION_MASTER_KEY to use your own. To use a local container instead, start it and pass
--db-url postgresql://checkstack:checkstack@localhost:5432/checkstack:

  docker run --name checkstack-dev-pg -d -p 5432:5432 \
    -e POSTGRES_USER=checkstack -e POSTGRES_PASSWORD=checkstack \
    -e POSTGRES_DB=checkstack postgres:16-alpine
`);
}

if (import.meta.main) {
  const code = await runDevServer(process.argv.slice(2));
  await exitDevProcess({ code });
}
