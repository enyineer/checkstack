import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { visualizer } from "rollup-plugin-visualizer";
import { emitPublicHtml } from "./src/build/emit-public-html";
import { fontPreloadPlugin } from "./src/build/font-preload";
import { bootHintsPlugin } from "./src/build/boot-hints";
import { bootShellHtmlPlugin } from "./src/build/boot-shell-html";
import {
  INLINE_COMMON_CHUNKS_EXCLUDE,
  chunkSingletonGuardPlugin,
} from "./src/build/chunk-singleton-guard";
// Relative (not the bare `@checkstack/ui/...` specifier): Vite's config loader
// externalizes bare node_modules imports, which would leave this `.ts` file
// un-transpiled at config-load time (ERR_UNKNOWN_FILE_EXTENSION). A relative
// path is bundled into the config instead.
import { monacoViteConfig } from "../ui/src/vite-monaco";
// Relative for the same reason: the boot shell's palette comes from the one
// Porcelain token source.
import { porcelainTokens } from "../ui/src/tokens/porcelain";
// Relative for the same reason: the host and every remote derive their shared
// dependency set from this one module.
import { defineFederationHost } from "../frontend-api/src/federation";
// Relative for the same reason: the one place that knows where the docs are mounted.
import { DOCS_BASE_PATH } from "../common/src/docs-links";

// Monorepo root is 2 levels up from core/frontend
const monorepoRoot = path.resolve(__dirname, "../..");

// The Monaco / VS Code editor stack (`@checkstack/ui`'s CodeEditor) needs
// `worker.format: "es"` and a `vscode` resolve alias. Both are produced by this
// shared helper - also consumed by @checkstack/dev-server - so the app's config
// and the standalone-plugin dev config never drift. The editor deps live in
// `core/ui`, so we resolve from there.
const monaco = monacoViteConfig({
  resolveFrom: [path.resolve(__dirname, "../ui")],
});

// https://vitejs.dev/config/
export default defineConfig(({ command }) => {
  // Backend URL for proxy. Defaults to the primary dev backend, but the
  // PR-preview instance overrides it via CHECKSTACK_DEV_BACKEND_URL so a merged
  // worktree's dev server proxies to the PREVIEW backend's random port instead
  // of the primary one.
  const backendUrl =
    process.env.CHECKSTACK_DEV_BACKEND_URL ?? "http://localhost:3000";

  // Proxy table shared by `server` (dev) and `preview` (prod-bundle preview).
  const proxy = {
    // Proxy API requests and WebSocket connections to backend.
    // Use regex to ensure /api-docs doesn't match (starts with /api but isn't an API call).
    "^/api/": {
      target: backendUrl,
      ws: true, // Enable WebSocket proxy
    },
    // REST mount served by oRPC's OpenAPIHandler on the backend (see
    // core/backend/src/plugin-manager/api-router.ts).
    "^/rest/": backendUrl,
    // ONLY runtime-plugin assets are proxied. The host's own hashed chunks live
    // at /assets/*.js and must be served locally (by the dev server from src, or
    // by `vite preview` from dist) - proxying all of /assets sends those to the
    // backend, which returns them as text/plain and breaks module loading.
    "/assets/plugins": backendUrl,
    // Platform endpoints (probes etc.) under /.checkstack/*.
    "/.checkstack": backendUrl,
    // OAuth discovery for MCP clients (RFC 9728 protected-resource and RFC 8414
    // authorization-server metadata). The backend's 401 advertises them on
    // BASE_URL (this origin in dev), so without the proxy the SPA fallback
    // answers with index.html and every OAuth MCP client fails discovery.
    "/.well-known": backendUrl,
    // In-app user guide served by the backend at /checkstack/* (distinct from
    // /.checkstack above). Requires `bun run --filter @checkstack/docs build`.
    [DOCS_BASE_PATH]: backendUrl,
  };

  return {
    // Tell Vite to look for .env files in monorepo root
    envDir: monorepoRoot,
    plugins: [
      react(),
      // Static boot splash + ShellSkeleton share one markup/stylesheet source.
      bootShellHtmlPlugin({ tokens: porcelainTokens }),
      // Preload the two first-paint font faces (Atkinson Next 400 / 700).
      fontPreloadPlugin(),
      // Fails the build if inlined common chunks duplicated a singleton module.
      chunkSingletonGuardPlugin(),
      // Admin-only: modulepreload the App chunk closure + session prefetch.
      bootHintsPlugin(),
      emitPublicHtml({ fallbackDir: path.resolve(__dirname, "dist") }),
      // Module Federation 2.0 host. Runtime (installed) frontend plugins are
      // built as MF remotes and registered at runtime (see plugin-loader.ts),
      // so no remotes are declared here. `shared` makes the host the single
      // owner of these singletons; remotes reuse the host's instances via the
      // share scope — this is what lets a separately-built plugin share the
      // host's React / Router / QueryClient / framework contexts (and is why
      // it works where a hand-rolled import-map externalisation could not).
      // @checkstack/ui is intentionally NOT shared wholesale: it is bundled per
      // consumer (tree-shaken) and its few React contexts are unified via a
      // registered (globalThis-keyed) context — see
      // core/frontend-api/src/registered-context.ts. The ONE exception is the
      // CodeEditor (Monaco / VS Code) stack: on a production build it is shared
      // as a singleton so the host owns the single editor instance (and builds
      // its `?worker&url` workers) while runtime plugins reuse it instead of
      // bundling Monaco. See `hostShared` in frontend-api/src/federation.ts for why this is build-only.
      defineFederationHost({ command }),
      // Bundle analysis, opt-in via `VITE_VISUALIZE=true bun run build`. Emits a
      // gzip/brotli-sized treemap to dist/stats.html so chunk composition can be
      // inspected reliably (instead of guessing from chunk names). Off by
      // default so normal builds are unaffected.
      ...(process.env.VITE_VISUALIZE
        ? [
            visualizer({
              filename:
                process.env.VITE_VISUALIZE === "json"
                  ? "dist/stats.json"
                  : "dist/stats.html",
              // `VITE_VISUALIZE=json` emits machine-readable raw data for
              // scripted analysis; anything else emits the interactive treemap.
              template:
                process.env.VITE_VISUALIZE === "json" ? "raw-data" : "treemap",
              gzipSize: true,
              brotliSize: true,
              title: "Checkstack frontend bundle",
            }),
          ]
        : []),
    ],
    // The @typefox/monaco-editor-react + @codingame/monaco-vscode-* stack
    // loads its language services in ES module workers.
    worker: monaco.worker,
    // Shared by the dev server AND `vite preview`, so a production-bundle
    // preview (`bun run --filter @checkstack/frontend preview`) talks to the
    // same local backend - useful for tracing real first-paint behavior on a
    // throttled network, which the unbundled dev server cannot represent.
    server: { proxy },
    preview: { proxy },
    // ============================================================
    // React instance sharing
    // ============================================================
    // - BUNDLED plugins (core/* and plugins/*): `resolve.dedupe` forces one
    //   React copy at build time when all imports are visible.
    // - RUNTIME (installed) plugins: Module Federation's share scope (see the
    //   `federation()` plugin above) hands them the host's React instance at
    //   load time.
    // ============================================================

    // Pre-bundle React deps for faster dev server startup (dev mode only)
    optimizeDeps: {
      include: [
        "react",
        "react-dom",
        "react-router",
        // NOTE (migration stage 1): the Monaco / VS Code editor stack
        // (@typefox/monaco-editor-react, monaco-languageclient, @codingame/*)
        // is intentionally NOT listed here. Those packages live in
        // @checkstack/ui's node_modules under bun's isolated store and are not
        // resolvable as bare specifiers from this app root, so listing them
        // errors ("Failed to resolve dependency ... present in
        // optimizeDeps.include"). The `require("vscode")` CJS interop is handled
        // by the `vscode` resolve.alias below.
      ],
    },
    build: {
      // Use esnext to support top-level await and modern ES features
      target: "esnext",
      // Source maps over the Monaco / VS Code (`@codingame/*`) stack roughly
      // DOUBLE the build's time and peak memory and ship ~MBs of `.js.map` into
      // the image - enough to OOM-thrash a CI runner (the Docker build hung
      // here). Off by default; opt in locally with `VITE_SOURCEMAP=true` when
      // you need to debug the production bundle.
      sourcemap: process.env.VITE_SOURCEMAP === "true",
      rolldownOptions: {
        output: {
          // Fewer, larger boot files. The ~40 local plugin entries pull ~370
          // tiny shared chunks; on a high-latency link the request count, not
          // the bytes, dominates (measured 573 -> 188 requests). Rolldown
          // copies small (<30 KB) common chunks into each importer instead of
          // emitting them as separate files. Modules that own state (React,
          // contexts, registries, the MF runtime) are excluded so they stay
          // single instances - and `chunkSingletonGuardPlugin` fails the build
          // if one is ever duplicated anyway.
          codeSplitting: {
            experimentalInlineCommonChunks: {
              maxSize: 30 * 1024,
              exclude: [...INLINE_COMMON_CHUNKS_EXCLUDE],
            },
          },
        },
      },
      // Monaco stays off the initial load via the `React.lazy(CodeEditor)`
      // boundary (see CodeEditor.tsx) — verified preserved under Module
      // Federation's automatic code-splitting. We do NOT hand-group chunks:
      // `@module-federation/vite` owns code-splitting and ignores
      // `manualChunks`.
    },
    resolve: {
      // Force all monorepo packages to use the same React copy at build time.
      // Without this, each workspace package can bundle its own React copy,
      // causing "useContext is null" errors from context mismatch.
      dedupe: [
        "react",
        "react-dom",
        "react-router",
        "react/jsx-runtime",
        "@tanstack/react-query",
      ],
      alias: {
        "@": path.resolve(__dirname, "./src"),
        // Alias the `vscode` npm-alias to its real package dir so @codingame's
        // CJS `require("vscode")` resolves under bun's isolated store instead
        // of leaking a runtime require. Resolved by monacoViteConfig above.
        ...monaco.resolve.alias,
      },
    },
  };
});
