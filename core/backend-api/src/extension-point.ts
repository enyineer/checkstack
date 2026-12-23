import { declaredId } from "@checkstack/common";
import type { PluginMetadata } from "@checkstack/common";
import type { ContributionRule, ContributionRules } from "./contribution";
import type { ServiceRef } from "./service-ref";

/**
 * A reference to an extension point. `T` is the HANDLE a contributing plugin
 * receives from `env.getExtensionPoint(ref)`: every method is already bound to
 * the calling plugin, so a contribution is just `handle.registerX(definition)`.
 * The plugin id (and anything derived from it, such as `<pluginId>.<id>`
 * qualified ids) comes from the caller, never from an argument.
 */
export interface ExtensionPoint<T> {
  id: string;
  /** One sentence on what contributing to this point does (listings, AI, docs). */
  description?: string;
  /** The platform release that introduced the point (`"1.0.0"`). */
  since?: string;
  /**
   * Set by {@link createSingleOwnerExtensionPoint}: exactly ONE plugin may
   * register (a slot such as "the storage backend"); a second contributor
   * fails its plugin's boot naming both plugins.
   */
  singleContributor?: boolean;
  /**
   * Services whose consumers must wait for the contributors: a plugin that
   * declares `registerInit({ contributes: [thisPoint] })` initializes before
   * every plugin that depends on one of these services. Use it when a
   * consumer needs the contributions to exist when its own `init` runs (the
   * queue manager needs the queue backends registered).
   */
  initBeforeConsumersOf?: ServiceRef<unknown>[];
  /**
   * What each handle method takes (see {@link ContributionRules}), so
   * `createTestPlugin` and `doctor` reject what the owner's registry rejects.
   */
  contributions?: Readonly<Record<string, ContributionRule>>;
  T: T; // phantom type for type safety
}

/**
 * Builds the handle one contributing plugin receives. Called once per
 * (extension point, contributing plugin) by the host, with that plugin's
 * metadata.
 */
export type ExtensionPointFactory<T> = (args: { plugin: PluginMetadata }) => T;

/** What `createExtensionPoint` takes beyond the handle type. */
export interface ExtensionPointOptions<T = unknown> {
  /** The plugin that owns the point (its `pluginMetadata`). */
  plugin: Pick<PluginMetadata, "pluginId">;
  /** The local id, singular camelCase (`"providerType"` -> `gitops.providerType`). */
  id: string;
  description?: string;
  since?: string;
  initBeforeConsumersOf?: ServiceRef<unknown>[];
  /**
   * What each method of the handle takes, one entry per method. With it, a
   * contributing plugin's unit test fails on an empty, foreign or repeated id,
   * an unbounded config and a misspelled method, as the host would at boot.
   */
  contributions?: ContributionRules<T>;
}

/**
 * Creates a reference to an extension point.
 */
export function createExtensionPoint<T>(
  { plugin, id, ...options }: ExtensionPointOptions<T>,
): ExtensionPoint<T> {
  return {
    ...options,
    id: declaredId({ plugin, id, what: "createExtensionPoint" }),
  } as ExtensionPoint<T>;
}

/**
 * Creates a reference to a SINGLE-OWNER extension point: only one plugin may
 * contribute to it. The host throws, naming both plugins, when a second one
 * asks for the handle. Use it where two contributors cannot coexist (the active
 * backend of a kind, a default); use {@link createExtensionPoint} for registries
 * that many plugins add to.
 */
export function createSingleOwnerExtensionPoint<T>(
  { plugin, id, ...options }: Omit<ExtensionPointOptions<T>, "initBeforeConsumersOf">,
): ExtensionPoint<T> {
  return {
    ...options,
    id: declaredId({ plugin, id, what: "createSingleOwnerExtensionPoint" }),
    singleContributor: true,
  } as ExtensionPoint<T>;
}

/** What one plugin contributed to an extension point, as listed by the host. */
export interface ExtensionPointContribution {
  /** The handle method the plugin called (`register`, `defineEntity`, ...). */
  method: string;
  /** The `id` (or `qualifiedId`) of the first argument, when it has one. */
  id?: string;
}

/** One extension point and everything registered on it on this instance. */
export interface ExtensionPointListing {
  id: string;
  description?: string;
  since?: string;
  /** The plugin that offers it (`undefined` while nobody has registered it). */
  owner?: string;
  singleContributor: boolean;
  contributors: Array<{
    pluginId: string;
    contributions: ExtensionPointContribution[];
  }>;
}
