import type { AnyContractRouter } from "@orpc/contract";
import type { ContractRegistry } from "@checkstack/backend-api";

/**
 * Contract map that notifies subscribers whenever an entry is added, replaced
 * or removed. It stays a plain `Map` so existing plugin-manager code that
 * `set`s / `delete`s contracts keeps working; the change notification is a
 * side effect of those mutations.
 */
export class ObservableContractMap extends Map<string, AnyContractRouter> {
  private readonly listeners = new Set<() => void>();

  override set(key: string, value: AnyContractRouter): this {
    super.set(key, value);
    this.notify();
    return this;
  }

  override delete(key: string): boolean {
    const removed = super.delete(key);
    if (removed) this.notify();
    return removed;
  }

  override clear(): void {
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
}: {
  contracts: Map<string, unknown>;
}): ContractRegistry {
  return {
    getContracts: () => contracts as ReadonlyMap<string, AnyContractRouter>,
    onChange: (listener) =>
      contracts instanceof ObservableContractMap
        ? contracts.subscribe(listener)
        : () => {},
  };
}
