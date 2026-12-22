/**
 * The one module of `@checkstack/frontend` the dev server replaces: the list of
 * plugins compiled into the app (`core/frontend/src/local-plugins.ts`).
 *
 * A real instance gets it from the monorepo's folders. Here it is the
 * platform's frontends, resolved from this package's dependencies
 * (`dev-host-frontends.ts`), plus the plugin under development, loaded from its
 * sources so a save hot-reloads it.
 */
import fs from "node:fs";
import path from "node:path";
import { isFirstPartyPackage } from "@checkstack/common";
import type { Plugin } from "vite";

export interface DevFrontendPlugin {
  /**
   * The npm names of the plugin's packages. A platform frontend among them (a
   * platform plugin under development) is loaded from its sources instead.
   */
  packages: readonly string[];
  /** Its frontend entry, or `undefined` when it has no frontend. */
  entry: string | undefined;
}

const HOST_FRONTENDS_FILE = path.join(import.meta.dirname, "dev-host-frontends.ts");

/** The frontend of another plugin the one under development builds on. */
export interface DevFrontendDependency {
  name: string;
  entry: string;
}

/** The source of the replacement module. It keeps `local-plugins.ts`'s interface. */
export function renderLocalPlugins({
  plugin,
  dependencies = [],
  hostFrontendsFile = HOST_FRONTENDS_FILE,
}: {
  plugin: DevFrontendPlugin;
  dependencies?: readonly DevFrontendDependency[];
  hostFrontendsFile?: string;
}): string {
  const name = plugin.packages[0] ?? "";
  return [
    `import { HOST_FRONTENDS } from ${JSON.stringify(hostFrontendsFile)};`,
    `export function localPlugins() {`,
    `  const own = new Set(${JSON.stringify(plugin.packages)});`,
    `  const sources = {};`,
    `  for (const [name, load] of Object.entries(HOST_FRONTENDS)) {`,
    `    if (!own.has(name)) sources[name] = { load, firstParty: true };`,
    `  }`,
    ...[...dependencies, ...(plugin.entry ? [{ name, entry: plugin.entry }] : [])].flatMap(
      (source) => [
        `  sources[${JSON.stringify(source.name)}] = {`,
        `    load: () => import(${JSON.stringify(source.entry)}),`,
        // Held to the registry's rules for installed plugins, as on a real
        // instance (namespaced extension and api ids, ...).
        `    firstParty: ${String(isFirstPartyPackage({ name: source.name }))},`,
        `  };`,
      ],
    ),
    `  return sources;`,
    `}`,
    ``,
  ].join("\n");
}

/** An absolute path as a glob that matches exactly it. */
export function literalGlob({ file }: { file: string }): string {
  return file
    .replaceAll("\\", "/")
    .replaceAll(/[()[\]{}!*?]/g, String.raw`\$&`);
}

export function createLocalPluginsPlugin({
  frontendDir,
  plugin,
  dependencies,
}: {
  frontendDir: string;
  plugin: DevFrontendPlugin;
  dependencies: readonly DevFrontendDependency[];
}): {
  plugin: Plugin;
  /** Every module graph root Vite must scan for dependencies to pre-bundle. */
  scanEntries: string[];
} {
  const replaced = fs.realpathSync(
    path.join(frontendDir, "src", "local-plugins.ts"),
  );
  return {
    plugin: {
      name: "checkstack-dev-local-plugins",
      enforce: "pre",
      load(id) {
        if (path.normalize(id.split("?", 1)[0]!) !== replaced) return;
        return renderLocalPlugins({ plugin, dependencies });
      },
    },
    scanEntries: [
      path.join(frontendDir, "src", "main.tsx"),
      HOST_FRONTENDS_FILE,
      ...dependencies.map((dependency) => dependency.entry),
      ...(plugin.entry ? [plugin.entry] : []),
    ].map((file) => literalGlob({ file })),
  };
}
