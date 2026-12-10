import type { PluginMetadata } from "@checkstack/common";

/**
 * A reference to an extension point. `T` is the HANDLE a contributing plugin
 * receives from `env.getExtensionPoint(ref)`: every method is already bound to
 * the calling plugin, so a contribution is just `handle.registerX(definition)`.
 * The plugin id (and anything derived from it, such as `<pluginId>.<id>`
 * qualified ids) comes from the caller, never from an argument.
 */
export interface ExtensionPoint<T> {
  id: string;
  T: T; // phantom type for type safety
}

/**
 * Builds the handle one contributing plugin receives. Called once per
 * (extension point, contributing plugin) by the host, with that plugin's
 * metadata.
 */
export type ExtensionPointFactory<T> = (args: { plugin: PluginMetadata }) => T;

/**
 * Creates a reference to an extension point.
 */
export function createExtensionPoint<T>(id: string): ExtensionPoint<T> {
  return { id } as ExtensionPoint<T>;
}
