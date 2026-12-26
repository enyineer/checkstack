import { type ContractRegistry } from "@checkstack/backend-api/host";
import type { AnyContractRouter } from "@orpc/contract";

export interface VersionedContract {
  pluginId: string;
  version: number;
  contract: AnyContractRouter;
}

/**
 * Contract map that notifies subscribers whenever an entry is added, replaced
 * or removed. It stays a plain `Map` so existing plugin-manager code that
 * `set`s / `delete`s contracts keeps working; the change notification is a
 * side effect of those mutations.
 */
export class ObservableContractMap extends Map<string, AnyContractRouter> {
  private readonly listeners = new Set<() => void>();
  /** `pluginId -> version -> contract`. The plain Map entry is the CURRENT (highest) version. */
  private readonly versions = new Map<string, Map<number, AnyContractRouter>>();

  /**
   * Record one contract version. The plain-Map entry (what the AI/MCP
   * projection, the contract registry and resource-kind collection read) is
   * always the highest registered version, i.e. the CURRENT contract.
   */
  setVersion({
    pluginId,
    version,
    contract,
  }: {
    pluginId: string;
    version: number;
    contract: AnyContractRouter;
  }): this {
    const perPlugin = this.versions.get(pluginId) ?? new Map();
    perPlugin.set(version, contract);
    this.versions.set(pluginId, perPlugin);
    const current = Math.max(...perPlugin.keys());
    super.set(pluginId, perPlugin.get(current) as AnyContractRouter);
    this.notify();
    return this;
  }

  /** Every registered `(pluginId, version, contract)`, ascending by version. */
  getAllVersions(): VersionedContract[] {
    const out: VersionedContract[] = [];
    for (const [pluginId, perPlugin] of this.versions) {
      for (const version of [...perPlugin.keys()].toSorted((a, b) => a - b)) {
        out.push({
          pluginId,
          version,
          contract: perPlugin.get(version) as AnyContractRouter,
        });
      }
    }
    // Contracts registered through the plain `set` (no version info) are v1.
    for (const [pluginId, contract] of this) {
      if (!this.versions.has(pluginId)) {
        out.push({ pluginId, version: 1, contract });
      }
    }
    return out;
  }

  /** The highest registered version of a plugin's contract (1 when unversioned). */
  getCurrentVersion({ pluginId }: { pluginId: string }): number {
    const perPlugin = this.versions.get(pluginId);
    return perPlugin ? Math.max(...perPlugin.keys()) : 1;
  }

  deleteAllVersions({ pluginId }: { pluginId: string }): void {
    this.versions.delete(pluginId);
    this.delete(pluginId);
  }

  override set(key: string, value: AnyContractRouter): this {
    super.set(key, value);
    this.notify();
    return this;
  }

  override delete(key: string): boolean {
    this.versions.delete(key);
    const removed = super.delete(key);
    if (removed) this.notify();
    return removed;
  }

  override clear(): void {
    this.versions.clear();
    const hadEntries = this.size > 0;
    super.clear();
    if (hadEntries) this.notify();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // A faulty subscriber must never break plugin registration.
      }
    }
  }
}

/**
 * Build the `core.contractRegistry` service over the plugin manager's contract
 * map. Change notifications fire only when the backing map is an
 * {@link ObservableContractMap}; a plain Map (test doubles) yields a static view.
 */
export function createContractRegistry({
  contracts,
  getPluginTitle,
}: {
  contracts: Map<string, unknown>;
  /** Looks a plugin's display title up in the plugin manager's metadata registry. */
  getPluginTitle?: (pluginId: string) => string | undefined;
}): ContractRegistry {
  return {
    ...(getPluginTitle ? { getPluginTitle } : {}),
    getContracts: () => contracts as ReadonlyMap<string, AnyContractRouter>,
    getVersion: (pluginId) =>
      contracts instanceof ObservableContractMap
        ? contracts.getCurrentVersion({ pluginId })
        : 1,
    onChange: (listener) =>
      contracts instanceof ObservableContractMap
        ? contracts.subscribe(listener)
        : () => {},
  };
}
