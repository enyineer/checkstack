/**
 * The plugins compiled into the app, each behind its own dynamic import.
 *
 * The glob is NON-eager: each plugin's `index.tsx` is its own dynamic chunk, so
 * rendering the app shell does NOT wait on downloading every plugin (and their
 * eager slot components).
 *
 * This list is a module of its own because it is the ONE thing the plugin dev
 * server (`checkstack-dev`) replaces: there, the platform's frontends come from
 * its installed packages and the plugin under development from its sources.
 * Everything else (boot, shell, loader, registry) is this app, unchanged. See
 * `core/dev-server/src/dev-local-plugins.ts`, which must keep this interface.
 */
export interface LocalPluginSource {
  load: () => Promise<unknown>;
  /**
   * Whether the plugin is part of the platform. The plugin under development is
   * not, so the registry holds it to the same rules as an installed one.
   */
  firstParty: boolean;
}

/**
 * A function, not a constant: `import.meta.glob` exists only under Vite, and
 * the loader's unit tests import this module without it.
 */
export function localPlugins(): Record<string, LocalPluginSource> {
  const bundled = {
    ...import.meta.glob("../../*-frontend/src/index.tsx"),
    ...import.meta.glob("../../../plugins/*-frontend/src/index.tsx"),
    // Single-package plugins (`checkstack.type: "plugin"`) keep their frontend
    // part under `src/frontend`.
    ...import.meta.glob("../../../plugins/*/src/frontend/index.tsx"),
  } as Record<string, () => Promise<unknown>>;
  return Object.fromEntries(
    Object.entries(bundled).map(([path, load]) => [
      path,
      { load, firstParty: true },
    ]),
  );
}
