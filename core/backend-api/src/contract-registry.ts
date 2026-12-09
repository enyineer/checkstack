import type { AnyContractRouter } from "@orpc/contract";

/**
 * Read-only view of the live plugin contract map (pluginId -> contract router).
 *
 * Platform plugins that derive behaviour from every plugin's contract (for
 * example ai-backend projecting procedures into AI tools) read this instead of
 * importing any plugin's `*-common` package. The map reflects plugins that are
 * registered or removed at runtime; subscribe with `onChange` to re-sync.
 */
export interface ContractRegistry {
  /** Current contracts keyed by plugin id. Treat as read-only. */
  getContracts(): ReadonlyMap<string, AnyContractRouter>;
  /**
   * Contract version of `getContracts().get(pluginId)` (the plugin's CURRENT,
   * i.e. highest, registered version). Defaults to 1 when the registry does
   * not track versions. Consumers that call a plugin's procedures by name
   * (the AI/MCP projection) address this version.
   */
  getVersion?(pluginId: string): number;
  /**
   * Display title of a registered plugin (its `pluginMetadata.title`), for
   * documentation surfaces. Undefined when the plugin is unknown or untitled.
   */
  getPluginTitle?(pluginId: string): string | undefined;
  /**
   * Subscribe to contract-map changes (a plugin registered its router or was
   * removed). Returns an unsubscribe function.
   */
  onChange(listener: () => void): () => void;
}
