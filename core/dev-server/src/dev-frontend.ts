/**
 * Runs a Vite dev server for the Checkstack app: `@checkstack/frontend` with
 * its own `index.html`, `main.tsx` and loader, so boot, shell and registry are
 * the ones of a real instance. One module is replaced: the list of plugins
 * compiled into the app, which here is the platform's frontends plus the plugin
 * under development (see `dev-local-plugins.ts`). Requests for the backend are
 * proxied to it, and wait while it (re)starts.
 */
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import type { Logger, Plugin, ProxyOptions, ViteDevServer } from "vite";
import { type DevPersona } from "@checkstack/common";
import {
  hasFrontendPart,
  PLUGIN_PART_SOURCES,
  frontendEntryFile,
} from "@checkstack/common/host";
import { DOCS_BASE_PATH } from "@checkstack/common/host";
import { FEDERATION_SHARED } from "@checkstack/frontend-api/host/federation-shared";
import { buildDevTailwindContent } from "./dev-frontend-css";
import {
  createBackendGatePlugin,
  type BackendStatus,
} from "./dev-backend-gate";
import { HOST_FRONTENDS } from "./dev-host-frontends";
import {
  createLocalPluginsPlugin,
  type DevFrontendDependency,
} from "./dev-local-plugins";
import { createPersonaShellPlugin } from "./dev-persona-shell";
import {
  prepareMonacoWorkers,
  type MonacoWorkerSetup,
  type ViteBuild,
} from "./dev-monaco-workers";
import type { MonacoViteConfig } from "@checkstack/ui/host/vite-monaco";

/**
 * Directory of THIS module (`@checkstack/dev-server`'s installed location).
 * `@checkstack/frontend`, `vite`, and `@vitejs/plugin-react` are
 * dev-server's own dependencies, so under a published
 * `bun install` layout they are reachable from here even though they are
 * NOT reachable from the plugin author's package — the plugin only
 * declares `@checkstack/dev-server`, never `@checkstack/frontend` or Vite
 * directly. See {@link resolveFromCandidates}.
 */
const DEV_SERVER_MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

/**
 * Resolve a package request from the FIRST base path under which it is
 * reachable, returning the resolved path or `undefined`.
 *
 * Bun's `createRequire(...).resolve()` throws a value that is NOT an
 * `instanceof Error` for an unresolvable specifier (a `ResolveError`-like
 * object), so a bare `try/catch` that rethrows leaks a non-Error up the
 * stack — which is exactly why the caller's `extractErrorMessage` used to
 * print the useless `"An error occurred"` fallback. We swallow the throw
 * per-candidate here and let the caller decide what to do with a clean
 * `undefined`.
 */
export function resolveFromCandidates({
  request,
  candidateBasePaths,
}: {
  request: string;
  candidateBasePaths: string[];
}): string | undefined {
  for (const base of candidateBasePaths) {
    try {
      return createRequire(path.join(base, "package.json")).resolve(request);
    } catch {
      // not reachable from this base — try the next
    }
  }
  return undefined;
}

// `vite` and `@vitejs/plugin-react` are lazily imported inside
// `startFrontendDevServer` so that consumers of this module which only
// touch `pickFrontendEntry` (notably the unit tests) don't trigger
// Vite's eager module init. Bun's test runner cross-mocks `fs.readFileSync`
// in plugin-discovery.test.ts; Vite's constants.js calls `readFileSync`
// at load time and trips that leaked mock. Lazy-importing keeps the test
// suite isolated.

interface FrontendDevOptions {
  /** Plugin author's cwd (the package whose frontend code we're dev'ing). */
  pluginCwd: string;
  /** HTTP port for the Vite dev server. */
  port: number;
  /** Backend dev server URL — `/api` and `/assets/plugins` are proxied here. */
  backendUrl: string;
  /** The persona the dev instance runs as (the switcher's default). */
  persona: DevPersona;
  /** Frontends of the plugins this one builds on (the platform's are known). */
  dependencies: readonly DevFrontendDependency[];
  /** Whether the backend answers, so requests wait for it instead of failing. */
  backendStatus: BackendStatus;
}

export async function startFrontendDevServer({
  pluginCwd,
  port,
  backendUrl,
  persona,
  dependencies,
  backendStatus,
}: FrontendDevOptions): Promise<ViteDevServer> {
  // Lazy-imported here to avoid Vite's eager module init when the dev
  // server isn't actually being launched (e.g. unit tests that only
  // exercise `pickFrontendEntry`).
  const [{ createLogger, createServer: createViteServer, build }, reactModule] =
    await Promise.all([import("vite"), import("@vitejs/plugin-react")]);
  const react = reactModule.default;

  // Resolve the @checkstack/frontend package: a version the plugin pins itself
  // wins, else the one this package depends on.
  const frontendPkgJsonPath = resolveFromCandidates({
    request: "@checkstack/frontend/package.json",
    candidateBasePaths: [pluginCwd, DEV_SERVER_MODULE_DIR],
  });
  if (!frontendPkgJsonPath) {
    throw new Error(
      "Could not resolve @checkstack/frontend. It ships as a dependency of @checkstack/dev-server; ensure your plugin's dev dependencies are installed (`bun install`).",
    );
  }
  const frontendDir = path.dirname(frontendPkgJsonPath);
  const indexHtmlPath = path.join(frontendDir, "index.html");
  if (!fs.existsSync(indexHtmlPath)) {
    throw new Error(
      `@checkstack/frontend at ${frontendDir} has no index.html — incompatible version?`,
    );
  }

  // The plugin's frontend entry. Cast: `JSON.parse` is typed `any`; we read
  // only these optional fields and every consumer treats them as optional.
  const pluginPkg = JSON.parse(
    fs.readFileSync(path.join(pluginCwd, "package.json"), "utf8"),
  ) as {
    name?: string;
    main?: string;
    exports?: unknown;
    checkstack?: { type?: string; bundle?: string[] };
  };
  const pluginEntry = pickFrontendEntry({
    pluginCwd,
    pluginPkg,
    resolveFrom: (request) =>
      resolveFromCandidates({
        request,
        candidateBasePaths: [pluginCwd, DEV_SERVER_MODULE_DIR],
      }),
  });
  const localPlugins = createLocalPluginsPlugin({
    frontendDir,
    plugin: {
      packages: [pluginPkg.name ?? "", ...(pluginPkg.checkstack?.bundle ?? [])],
      entry: pluginEntry,
    },
    dependencies,
  });

  // Build the Tailwind/PostCSS pipeline for the dev shell. `@checkstack/
  // frontend` now ships the Tailwind toolchain as RUNTIME deps and exports
  // a `tailwind-preset` subpath, so we can assemble the pipeline from a
  // published install. The key win over the frontend's own config: we
  // inject the plugin under development's source globs into `content`, so a
  // plugin author's custom utility classes compile in dev. Returns
  // `undefined` (→ Vite default PostCSS) if the toolchain can't be loaded.
  const postcssPlugins = await loadDevPostcssPlugins({
    frontendDir,
    pluginCwd,
    pluginEntry,
  });

  // Monaco / VS Code editor Vite settings (ES-module workers + the `vscode`
  // alias) from @checkstack/frontend's shared helper, so the dev server matches
  // the app's config instead of drifting. Without the `vscode` alias,
  // @checkstack/ui's CodeEditor leaks a runtime `require("vscode")` into the
  // browser. Returns `undefined` when the editor stack isn't resolvable — the
  // dev server still starts; the editor just isn't configured.
  const monaco = await loadMonacoViteConfig({ frontendDir, pluginCwd });

  // Pre-build @checkstack/ui's Monaco language workers and redirect its
  // `?worker&url` imports to them. In a standalone install @checkstack/ui is a
  // pre-bundled npm dep and Vite can't process those worker imports during
  // pre-bundling; this serves pre-built bundles instead so the CodeEditor
  // renders. See dev-monaco-workers.ts. `undefined` (editor degrades, dev
  // server still starts) when the editor stack or build is unavailable.
  const monacoWorkers = monaco
    ? await loadMonacoWorkers({
        frontendDir,
        pluginCwd,
        vscodeDir: monaco.resolve.alias.vscode,
        buildFn: build,
      })
    : undefined;

  const server = await createViteServer({
    root: frontendDir,
    configFile: false, // we control the config inline
    customLogger: quietWhileRestarting({
      logger: createLogger(),
      status: backendStatus,
    }),
    server: {
      port,
      strictPort: true,
      proxy: createBackendProxy({ backendUrl }),
    },
    // Explicit PostCSS chain (Tailwind preset + plugin globs + autoprefixer)
    // when it could be assembled — overrides Vite's auto-discovery of the
    // frontend's own `postcss.config.js`, whose Tailwind `content` globs are
    // relative to the dev cwd and never reach the plugin under development.
    ...(postcssPlugins ? { css: { postcss: { plugins: postcssPlugins } } } : {}),
    plugins: [
      // First, so the session probe is answered before the `/api` proxy.
      createPersonaShellPlugin({ defaultPersona: persona }),
      // Before the proxy too: requests wait for a (re)starting backend.
      createBackendGatePlugin({ status: backendStatus }),
      react(),
      ...(await loadBootShellPlugins({ frontendDir })),
      localPlugins.plugin,
      // Serves the pre-built Monaco worker bundles (no-op when absent).
      ...(monacoWorkers ? [monacoWorkers.plugin] : []),
    ],
    // ES-module worker format for the Monaco language workers (no-op when the
    // editor stack isn't resolvable).
    ...(monaco ? { worker: monaco.worker } : {}),
    resolve: {
      // Share a single copy of each host singleton between the dev shell and
      // the plugin, as Module Federation does on a real instance.
      dedupe: [...Object.keys(FEDERATION_SHARED), "react/jsx-runtime"],
      alias: [
        // `vscode` npm-alias → real @codingame package dir (see monacoViteConfig).
        ...(monaco
          ? [{ find: "vscode", replacement: monaco.resolve.alias.vscode }]
          : []),
        // Redirect @checkstack/ui's `?worker&url` worker imports to the
        // pre-built bundles served by the plugin above (see dev-monaco-workers).
        ...(monacoWorkers?.aliases ?? []),
      ],
    },
    // Everything that reaches the browser, listed so Vite pre-bundles it in one
    // pass: a dependency found later makes it bundle again and reload the page.
    optimizeDeps: { entries: localPlugins.scanEntries },
  });

  await server.listen();
  return server;
}

/**
 * Drops the proxy's connection errors while the backend is not up: the open
 * page's live connection keeps retrying then, and a stack trace per try would
 * push the error the author has to read off the screen.
 */
export function quietWhileRestarting({
  logger,
  status,
}: {
  logger: Logger;
  status: Pick<BackendStatus, "get">;
}): Logger {
  return {
    ...logger,
    error: (message, options) => {
      if (/proxy (?:socket )?error/.test(message) && status.get() !== "ready") {
        return;
      }
      logger.error(message, options);
    },
  };
}

/**
 * The paths the backend serves, as in the app's own `vite.config.ts` (which
 * `dev-frontend.test.ts` compares this table with). `/api` alone would also
 * match `/api-docs`, a page of the app.
 */
export function createBackendProxy({
  backendUrl,
}: {
  backendUrl: string;
}): Record<string, ProxyOptions> {
  return {
    "^/api/": { target: backendUrl, changeOrigin: true, ws: true },
    "^/rest/": { target: backendUrl, changeOrigin: true },
    "/assets/plugins": { target: backendUrl, changeOrigin: true },
    "/.checkstack": { target: backendUrl, changeOrigin: true },
    "/.well-known": { target: backendUrl, changeOrigin: true },
    [DOCS_BASE_PATH]: { target: backendUrl, changeOrigin: true },
  };
}

/**
 * The app's own boot-splash plugin (`src/build/boot-shell-html.ts`), so the
 * first load shows the loading frame instead of a blank page.
 */
async function loadBootShellPlugins({
  frontendDir,
}: {
  frontendDir: string;
}): Promise<Plugin[]> {
  try {
    const [{ bootShellHtmlPlugin }, { porcelainTokens }] = await Promise.all([
      import(
        pathToFileURL(path.join(frontendDir, "src/build/boot-shell-html.ts")).href
      ),
      import(
        pathToFileURL(
          path.join(
            path.dirname(
              createRequire(path.join(frontendDir, "package.json")).resolve(
                "@checkstack/ui/package.json",
              ),
            ),
            "src/tokens/porcelain.ts",
          ),
        ).href
      ),
    ]);
    return [bootShellHtmlPlugin({ tokens: porcelainTokens })];
  } catch {
    // Cosmetic: the app still loads without its splash.
    return [];
  }
}

/**
 * The Vite config types `css.postcss` as a `string | (ProcessOptions & {
 * plugins?: PostCSS.AcceptedPlugin[] })`. We pull the plugin element type
 * straight out of that shape so the helper stays free of `any` without
 * depending on the `postcss` types package directly (we only depend on
 * `vite`, which re-exposes them).
 */
type ViteCss = NonNullable<import("vite").UserConfig["css"]>;
type ViteCssPostcssObject = Extract<ViteCss["postcss"], { plugins?: unknown }>;
type PostcssPlugin = NonNullable<ViteCssPostcssObject["plugins"]>[number];

/** The fields we read off `@checkstack/frontend`'s tailwind preset. */
interface TailwindPreset {
  [key: string]: unknown;
}

/**
 * Build the Monaco / VS Code editor Vite settings from `@checkstack/frontend`'s
 * shared `monacoViteConfig` helper — the SAME settings the frontend's own
 * `vite.config.ts` uses, so the dev server and the app never drift.
 *
 * The editor stack (`@typefox/monaco-editor-react`, `@codingame/*`) lives in
 * `@checkstack/ui`'s dependencies, so we resolve from the plugin's installed
 * `@checkstack/ui` location (falling back to the frontend / plugin / dev-server
 * dirs). Returns `undefined` on any failure (e.g. `@checkstack/ui` not
 * installed, or an editor-less plugin) — the dev server still starts; only the
 * in-browser editor's language features are unavailable. Mirrors
 * {@link loadDevPostcssPlugins}: a frontend-tooling hiccup never takes the dev
 * server down.
 */
async function loadMonacoViteConfig({
  frontendDir,
  pluginCwd,
}: {
  frontendDir: string;
  pluginCwd: string;
}): Promise<MonacoViteConfig | undefined> {
  try {
    // Load the helper from the RESOLVED `@checkstack/ui` (a peer the plugin
    // author installs), mirroring loadDevPostcssPlugins — never a static
    // import, so `@checkstack/ui` stays a peer dep rather than becoming a hard
    // runtime dependency of the dev server.
    const helperPath = resolveFromCandidates({
      request: "@checkstack/ui/host/vite-monaco",
      candidateBasePaths: [frontendDir, pluginCwd, DEV_SERVER_MODULE_DIR],
    });
    if (!helperPath) return undefined;
    const mod = await import(pathToFileURL(helperPath).href);
    // Cast: dynamic `import()`'s namespace is untyped. `monacoViteConfig` is the
    // documented export of `@checkstack/ui/host/vite-monaco`; a wrong-shaped
    // module is caught by the surrounding try/catch (→ undefined fallback).
    const buildConfig = mod.monacoViteConfig as (args: {
      resolveFrom: string[];
    }) => MonacoViteConfig;
    return buildConfig({ resolveFrom: monacoResolveFrom({ frontendDir, pluginCwd }) });
  } catch {
    return undefined;
  }
}

/**
 * Candidate base dirs to resolve the Monaco editor stack from. The stack
 * (`@typefox/monaco-editor-react`, `@codingame/*`) lives in `@checkstack/ui`'s
 * deps, so the ui package's dir comes first, falling back to the frontend /
 * plugin / dev-server dirs.
 */
function monacoResolveFrom({
  frontendDir,
  pluginCwd,
}: {
  frontendDir: string;
  pluginCwd: string;
}): string[] {
  const uiPkgJson = resolveFromCandidates({
    request: "@checkstack/ui/package.json",
    candidateBasePaths: [frontendDir, pluginCwd, DEV_SERVER_MODULE_DIR],
  });
  return [
    ...(uiPkgJson ? [path.dirname(uiPkgJson)] : []),
    frontendDir,
    pluginCwd,
    DEV_SERVER_MODULE_DIR,
  ];
}

/**
 * `node_modules/.cache` home for the pre-built Monaco workers, falling back to
 * a tmp dir if the plugin's `node_modules` isn't writable.
 */
function monacoWorkerCacheDir({ pluginCwd }: { pluginCwd: string }): string {
  const preferred = path.join(
    pluginCwd,
    "node_modules",
    ".cache",
    "checkstack-dev-monaco",
  );
  try {
    fs.mkdirSync(preferred, { recursive: true });
    return preferred;
  } catch {
    const fallback = path.join(os.tmpdir(), "checkstack-dev-monaco");
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

/**
 * Pre-build (cached) @checkstack/ui's Monaco language workers and return the
 * Vite wiring that redirects its `?worker&url` imports to the pre-built
 * bundles. See {@link prepareMonacoWorkers}. Returns `undefined` (editor
 * degrades gracefully) on any failure.
 */
async function loadMonacoWorkers({
  frontendDir,
  pluginCwd,
  vscodeDir,
  buildFn,
}: {
  frontendDir: string;
  pluginCwd: string;
  vscodeDir: string;
  buildFn: ViteBuild;
}): Promise<MonacoWorkerSetup | undefined> {
  return prepareMonacoWorkers({
    resolveFrom: monacoResolveFrom({ frontendDir, pluginCwd }),
    vscodeDir,
    cacheBaseDir: monacoWorkerCacheDir({ pluginCwd }),
    buildFn,
  });
}

/**
 * Assemble the dev PostCSS plugin chain — the shared `@checkstack/frontend`
 * Tailwind preset (theme + `tailwindcss-animate`) with a `content` glob set
 * that reaches the plugin author's OWN sources, plus autoprefixer.
 *
 * Returns `undefined` when the chain cannot be built (e.g. an older
 * `@checkstack/frontend` without the preset/toolchain, or `tailwindcss` not
 * resolvable). In that case the caller falls back to Vite's default PostCSS
 * auto-discovery — the dev server still starts. This mirrors the rest of
 * this module: a CSS-pipeline hiccup must never take the dev server down.
 */
async function loadDevPostcssPlugins({
  frontendDir,
  pluginCwd,
  pluginEntry,
}: {
  frontendDir: string;
  pluginCwd: string;
  pluginEntry: string | undefined;
}): Promise<PostcssPlugin[] | undefined> {
  try {
    // `tailwindcss` + `autoprefixer` ship as `@checkstack/frontend`'s
    // RUNTIME deps, so they are reachable from the frontend root in any
    // layout (monorepo or published install).
    const frontendRequire = createRequire(
      path.join(frontendDir, "package.json"),
    );
    const tailwindModule = await import(
      pathToFileURL(frontendRequire.resolve("tailwindcss")).href
    );
    const autoprefixerModule = await import(
      pathToFileURL(frontendRequire.resolve("autoprefixer")).href
    );
    // Cast: dynamic `import()` of CJS/ESM packages is typed `any` for the
    // namespace, so `.default` is untyped. `tailwindcss` and `autoprefixer`
    // are the canonical PostCSS-plugin factories; we assert the call
    // signatures we actually use. A wrong-shaped module is caught by the
    // surrounding try/catch (falls back to Vite's default PostCSS).
    const tailwindcss = tailwindModule.default as (
      config: TailwindPreset & { content: string[] },
    ) => PostcssPlugin;
    const autoprefixer = autoprefixerModule.default as () => PostcssPlugin;

    // The shared theme + tailwindcss-animate, exported as a public subpath
    // so we don't reach into frontend internals. It carries no `content`.
    const presetPath = frontendRequire.resolve(
      "@checkstack/frontend/tailwind-preset",
    );
    const presetModule = await import(pathToFileURL(presetPath).href);
    // Cast: the preset is a JS module typed `any`; we spread it into the
    // tailwind config and only add `content`, so the loose shape suffices.
    const preset = (presetModule.default ?? presetModule) as TailwindPreset;

    // Everything else the page renders: the shared UI library and the
    // platform's own frontends, as in the app's `tailwind.config.js`.
    const extraSourceDirs = ["@checkstack/ui", ...Object.keys(HOST_FRONTENDS)]
      .map((name) =>
        resolveFromCandidates({
          request: `${name}/package.json`,
          candidateBasePaths: [frontendDir, DEV_SERVER_MODULE_DIR, pluginCwd],
        }),
      )
      .filter((file) => file !== undefined)
      .map((file) => path.join(path.dirname(file), "src"));

    const content = buildDevTailwindContent({
      frontendDir,
      pluginCwd,
      pluginEntry,
      extraSourceDirs,
    });

    return [tailwindcss({ ...preset, content }), autoprefixer()];
  } catch {
    // Any failure → fall back to Vite's default PostCSS discovery.
    return undefined;
  }
}

/**
 * Find the `package.json` of a bundle sibling that lives as a FILESYSTEM
 * sibling of the plugin (not a node_modules entry).
 *
 * A standalone scaffold lays the trio out as `packages/<base>-common`,
 * `packages/<base>-backend`, `packages/<base>-frontend`. The `-frontend`
 * package is referenced only via `checkstack.bundle` — nothing `depends`
 * on it as an npm package — so bun never links it into any
 * `node_modules`, and `require.resolve("@scope/<base>-frontend")` cannot
 * find it from anywhere. We instead scan the directories next to the
 * plugin's own directory for one whose `package.json#name` matches.
 *
 * Pure: every FS touch is injected so the unit suite can drive it without
 * disk.
 */
export function findSiblingPackageDir({
  pluginCwd,
  siblingName,
  listDir = (dir) =>
    fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name),
  readFile = (p) => fs.readFileSync(p, "utf8"),
}: {
  pluginCwd: string;
  siblingName: string;
  /** List the immediate subdirectory names of a directory. */
  listDir?: (dir: string) => string[];
  readFile?: (p: string) => string;
}): string | undefined {
  const parent = path.dirname(pluginCwd);
  let entries: string[];
  try {
    entries = listDir(parent);
  } catch {
    return undefined;
  }
  for (const name of entries) {
    const candidate = path.join(parent, name, "package.json");
    try {
      // Cast: `JSON.parse` is typed `any`; we only compare the optional
      // `name` string. A malformed/unexpected shape simply won't match.
      const pkg = JSON.parse(readFile(candidate)) as { name?: string };
      if (pkg.name === siblingName) return candidate;
    } catch {
      // not a package dir, unreadable, or malformed — skip
    }
  }
  return undefined;
}

/**
 * Resolve the entry file Vite should load for the plugin's frontend.
 *
 *   - For a `-frontend` plugin: the cwd's own `main` field.
 *   - For a bundle primary (e.g. `-backend` with `checkstack.bundle`
 *     listing a `-frontend` sibling): the sibling's `main`. Resolved
 *     through node_modules when the sibling is an installed package, or —
 *     for a standalone workspace where the sibling is only a filesystem
 *     neighbour — by scanning sibling directories (see
 *     {@link findSiblingPackageDir}).
 *
 * `undefined` for a plugin without a frontend: the shell then shows the
 * platform alone, which is where a backend-only contribution appears.
 *
 * Pure: all FS lookups go through injected hooks so the test suite can
 * drive every branch without touching disk.
 */
export function pickFrontendEntry({
  pluginCwd,
  pluginPkg,
  resolveFrom,
  findSiblingDir,
  readFile = (p) => fs.readFileSync(p, "utf8"),
}: {
  pluginCwd: string;
  pluginPkg: {
    main?: string;
    exports?: unknown;
    checkstack?: { type?: string; bundle?: string[] };
  };
  /**
   * Optional injection. Defaults to a `createRequire` rooted at the
   * plugin's package.json — same resolution path as `bun run` at
   * runtime.
   */
  resolveFrom?: (request: string) => string | undefined;
  /**
   * Optional injection: locate a bundle sibling that lives as a filesystem
   * neighbour rather than a node_modules entry. Defaults to
   * {@link findSiblingPackageDir} rooted at the plugin's directory.
   */
  findSiblingDir?: (siblingName: string) => string | undefined;
  readFile?: (p: string) => string;
}): string | undefined {
  if (pluginPkg.checkstack?.type === "plugin") {
    // A single-package plugin: the frontend part is its `./frontend` entry.
    return path.resolve(
      pluginCwd,
      frontendEntryFile({ pkg: pluginPkg }) ?? PLUGIN_PART_SOURCES.frontend,
    );
  }
  if (hasFrontendPart({ type: pluginPkg.checkstack?.type ?? "" })) {
    return path.resolve(pluginCwd, pluginPkg.main ?? "src/index.tsx");
  }
  // Bundle primary — find a `-frontend` sibling and resolve its entry.
  const resolver =
    resolveFrom ??
    ((request: string): string | undefined => {
      try {
        return createRequire(path.join(pluginCwd, "package.json")).resolve(
          request,
        );
      } catch {
        return undefined;
      }
    });
  const siblingDirFinder =
    findSiblingDir ??
    ((siblingName: string): string | undefined =>
      findSiblingPackageDir({ pluginCwd, siblingName, readFile }));
  const siblings = pluginPkg.checkstack?.bundle ?? [];
  for (const sibling of siblings) {
    if (!sibling.endsWith("-frontend")) continue;
    // node_modules resolution first (monorepo / installed sibling), then a
    // filesystem-neighbour scan (standalone workspace whose -frontend is a
    // sibling package, not a dependency).
    const pkgJsonPath =
      resolver(`${sibling}/package.json`) ?? siblingDirFinder(sibling);
    if (!pkgJsonPath) continue;
    try {
      // Cast: `JSON.parse` is typed `any`; we read only the optional
      // `main` field and default it when absent.
      const pkg = JSON.parse(readFile(pkgJsonPath)) as { main?: string };
      return path.resolve(
        path.dirname(pkgJsonPath),
        pkg.main ?? "src/index.tsx",
      );
    } catch {
      // sibling installed but malformed; try the next
    }
  }
  return undefined;
}
