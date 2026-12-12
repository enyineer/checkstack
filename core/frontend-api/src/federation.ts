/**
 * Module Federation build helpers: the ONE place the host / remote shared
 * dependency set is declared.
 *
 * The host app (`core/frontend`) and every runtime frontend plugin build with
 * the SAME `shared` list, so a remote reuses the host's singleton React,
 * router, query client and framework API instead of bundling its own. A remote
 * whose list drifted from the host's would silently load a second React; both
 * sides therefore derive from {@link FEDERATION_SHARED} and nothing else.
 *
 * Build-time only. Import it from a `vite.config.ts` (never from app code):
 *
 * ```ts
 * import { defineFederationRemote } from "@checkstack/frontend-api/federation";
 * export default defineFederationRemote();
 * ```
 *
 * It needs `vite`, `@vitejs/plugin-react` and `@module-federation/vite` (the
 * scaffolded plugin lists all three as dev dependencies).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { federation } from "@module-federation/vite";
import react from "@vitejs/plugin-react";
import type { PluginOption, UserConfig } from "vite";
import {
  FEDERATION_EDITOR_KEY,
  FEDERATION_SHARED,
  type FederationShare,
} from "./federation-shared";
import { remoteAssetBase } from "./remote-asset-base";

export {
  FEDERATION_EDITOR_KEY,
  FEDERATION_SHARED,
  type FederationShare,
} from "./federation-shared";

type FederationSharedOption = NonNullable<
  Parameters<typeof federation>[0]["shared"]
>;

/**
 * The lean set a pure, prop-only renderer needs (the public status-page
 * remotes): `react` plus the framework API whose registry the host must own.
 * `react-dom` / router / query client are left UNSHARED on purpose: such a
 * renderer renders none of them, they only appear as dead code re-exported by
 * bundled `*-common` packages, and the MF consume shim for an async-shared
 * singleton does not re-export named bindings, so binding that dead code to a
 * shared shim fails the build. Unshared, they bundle their real modules and are
 * tree-shaken out of the emitted remote.
 */
export const FEDERATION_SHARED_LEAN: readonly string[] = [
  "react",
  "@checkstack/frontend-api",
];


/** Name the host registers its federation container under. */
export const FEDERATION_HOST_NAME = "checkstack_host";

/** Which shared set a remote builds against. */
export type FederationSharedSet = "full" | "lean";

/**
 * Module Federation remote name for a runtime plugin, derived deterministically
 * from its npm package name so the host and the plugin's federation config
 * agree without coordination (identifier-safe, as MF requires).
 * e.g. `@acme/widget-frontend` -> `acme_widget_frontend`.
 */
export function federationRemoteName({
  packageName,
}: {
  packageName: string;
}): string {
  return packageName.replace(/^@/, "").replaceAll(/[^a-zA-Z0-9]/g, "_");
}

/**
 * The `shared` map for a REMOTE. The editor is CONSUME-ONLY (`import: false`):
 * the remote never bundles a fallback, so the heavy `@codingame/*` /
 * `monaco-languageclient` / `vscode` subtree stays out of the plugin build and
 * the host is the sole provider.
 */
export function remoteShared({
  sharedSet = "full",
}: { sharedSet?: FederationSharedSet } = {}): Record<string, FederationShare> {
  const base: Record<string, FederationShare> =
    sharedSet === "lean"
      ? Object.fromEntries(
          FEDERATION_SHARED_LEAN.map((key) => [key, FEDERATION_SHARED[key]]),
        )
      : { ...FEDERATION_SHARED };
  return {
    ...base,
    [FEDERATION_EDITOR_KEY]: {
      singleton: true,
      requiredVersion: false,
      import: false,
    },
  };
}

/**
 * The `shared` map for the HOST. Every singleton is `eager` (the host must
 * populate the share scope before any remote reads it). The editor is shared
 * only on a production build: in dev, runtime plugins are compiled straight into
 * the host, nothing consumes the share, and an eager share would force Vite's
 * dependency optimizer to crawl the editor's dynamic `?worker&url` subtree,
 * which is not resolvable from the app root. It MUST be eager in a build because
 * remotes consume it with `import: false` and the consume shim reads the share
 * scope after bootstrap rather than lazily invoking the provider; eager only
 * loads the light wrapper (Monaco itself stays behind a dynamic import).
 */
export function hostShared({
  command,
}: {
  command: "build" | "serve";
}): Record<string, FederationShare> {
  const shared: Record<string, FederationShare> = {};
  for (const [key, share] of Object.entries(FEDERATION_SHARED)) {
    shared[key] = { ...share, eager: true };
  }
  if (command === "build") {
    shared[FEDERATION_EDITOR_KEY] = {
      singleton: true,
      eager: true,
      requiredVersion: false,
    };
  }
  return shared;
}

function toFederationShared(
  shared: Record<string, FederationShare>,
): FederationSharedOption {
  return shared as FederationSharedOption;
}

/** The federation plugin for the host app (`core/frontend`). No remotes are declared; they register at runtime. */
export function defineFederationHost({
  command,
}: {
  command: "build" | "serve";
}): PluginOption {
  return federation({
    name: FEDERATION_HOST_NAME,
    remotes: {},
    shared: toFederationShared(hostShared({ command })),
  });
}

export interface DefineFederationRemoteOptions {
  /** The plugin package directory (default: `process.cwd()`, where `vite build` runs). */
  root?: string;
  /** Module exposed to the host as `<remote>/plugin` (default `./src/index.tsx`). */
  entry?: string;
  /** `lean` for a prop-only renderer (see {@link FEDERATION_SHARED_LEAN}); default `full`. */
  sharedSet?: FederationSharedSet;
}

/**
 * The complete Vite config that builds a frontend plugin as a Module Federation
 * remote: the host serves its assets under `/assets/plugins/<package>/`, loads
 * `<remote>/plugin`, and hands it the shared singletons.
 *
 * Used by `bun run build` / `bun run pack`. Local dev (`checkstack-dev`)
 * compiles the plugin into the host directly, so this config is only exercised
 * at pack time.
 */
export function defineFederationRemote({
  root = process.cwd(),
  entry = "./src/index.tsx",
  sharedSet = "full",
}: DefineFederationRemoteOptions = {}): UserConfig {
  const pkg = JSON.parse(
    readFileSync(path.join(root, "package.json"), "utf8"),
  ) as { name?: string; version?: string };
  if (!pkg.name) {
    throw new Error(
      `defineFederationRemote: ${root}/package.json has no "name".`,
    );
  }
  return {
    root,
    // The host serves this plugin's assets under
    // /assets/plugins/<package>/@<version>/, so bake that base in to make the
    // federation manifest's chunk URLs resolve. The version gives every version
    // its own URLs: an open page that loads a reinstalled version must not get
    // the modules it already imported from the old one.
    base: remoteAssetBase({ packageName: pkg.name, version: pkg.version }),
    plugins: [
      react(),
      federation({
        name: federationRemoteName({ packageName: pkg.name }),
        filename: "remoteEntry.js",
        manifest: true,
        // No remote type generation: the host loads this plugin dynamically and
        // never imports its types, and the DTS step otherwise fails and can
        // abort the build before the federation manifest is written.
        dts: false,
        exposes: { "./plugin": entry },
        shared: toFederationShared(remoteShared({ sharedSet })),
      }),
    ],
    build: {
      target: "esnext",
      outDir: "dist",
      emptyOutDir: true,
      minify: true,
      // A remote has no HTML entry; without an explicit input the federation
      // plugin falls back to `index.html` and the build fails with
      // UNRESOLVED_ENTRY. Point it at the exposed module so `remoteEntry.js` +
      // `mf-manifest.json` are produced instead.
      rollupOptions: { input: entry },
    },
  };
}
