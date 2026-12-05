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
   * Subscribe to contract-map changes (a plugin registered its router or was
   * removed). Returns an unsubscribe function.
   */
  onChange(listener: () => void): () => void;
}
