import { assertDottedId } from "@checkstack/common";
export type ServiceRef<T> = {
  id: string;
  T: T;
  /**
   * `"host"` marks a privileged service: only plugins that ship with the
   * platform may depend on it (the host refuses a runtime-installed plugin).
   * Absent for every ordinary, plugin-facing service.
   */
  scope?: "host";
  toString(): string;
};

export function createServiceRef<T>(id: string): ServiceRef<T> {
  assertDottedId({ id, what: "createServiceRef" });
  return {
    id,
    T: undefined as T,
    toString() {
      return `ServiceRef(${id})`;
    },
  };
}

/**
 * A privileged service ref. Re-exported only from `@checkstack/backend-api/host`:
 * the service lets its holder act beyond one plugin's own data (resolve every
 * plugin's contract, impersonate a user, install plugin code), so the host
 * resolves it for platform plugins only.
 */
export function createHostServiceRef<T>(id: string): ServiceRef<T> {
  return { ...createServiceRef<T>(id), scope: "host" };
}
