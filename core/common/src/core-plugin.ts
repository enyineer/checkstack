/**
 * The owner of the ids the platform itself declares (`core.config.updated`,
 * `core.shell.banner`). A plugin passes its own `pluginMetadata` instead.
 */
export const corePlugin = { pluginId: "core" } as const;
