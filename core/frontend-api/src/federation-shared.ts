/**
 * The Module Federation shared-singleton set, split out of `federation.ts` so
 * tooling that only READS it (`checkstack-scripts doctor`) does not load Vite
 * and the federation plugin. `federation.ts` re-exports everything here: this
 * stays the ONE declaration host and remotes both build from.
 */

/**
 * The share options we actually use. `@module-federation/vite` publishes a
 * `shared` type that is NARROWER than the MF runtime it drives: it omits
 * `eager` and types `requiredVersion` as `string` only. The runtime supports
 * both, so we author against this accurate shape and bridge the plugin's
 * outdated parameter type with one cast in `toFederationShared`.
 */
export interface FederationShare {
  singleton?: boolean;
  eager?: boolean;
  /** `false` skips version negotiation (a `workspace:*` first-party package). */
  requiredVersion?: string | false;
  /** `false` makes the module CONSUME-ONLY: no local fallback is bundled. */
  import?: false;
}

/**
 * Singletons every host and remote shares. Remotes reuse the host's instance
 * through the MF share scope. `@checkstack/ui` is deliberately NOT shared
 * wholesale: it is bundled (tree-shaken) per consumer and its few React
 * contexts are unified through a registered, `globalThis`-keyed context (see
 * `registered-context.ts`).
 */
export const FEDERATION_SHARED: Readonly<Record<string, FederationShare>> = {
  react: { singleton: true, requiredVersion: "^19.0.0" },
  "react-dom": { singleton: true, requiredVersion: "^19.0.0" },
  "react-router": { singleton: true, requiredVersion: "^8.0.0" },
  "@tanstack/react-query": { singleton: true, requiredVersion: "^5.0.0" },
  // First-party, version-locked to the host: skip negotiation (the dependency
  // range is `workspace:*`, not a semver range).
  "@checkstack/frontend-api": { singleton: true, requiredVersion: false },
};

/** The CodeEditor (Monaco / VS Code) stack, the one shared piece of `@checkstack/ui`. */
export const FEDERATION_EDITOR_KEY = "@checkstack/ui/code-editor";
