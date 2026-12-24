import { declaredId, type DeclaringPlugin } from "@checkstack/common";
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

/** What a service ref is declared with. */
export interface CreateServiceRefInput {
  /** The plugin that provides the service (its `pluginMetadata`). */
  plugin: DeclaringPlugin;
  /** The local id; the service id is `<pluginId>.<id>`. */
  id: string;
}

/**
 * Declare a service other plugins may depend on.
 *
 * @example
 * ```ts
 * export interface Stations {
 *   nameOf(args: { id: string }): Promise<string | undefined>;
 * }
 *
 * export const stationsRef = createServiceRef<Stations>({
 *   plugin: pluginMetadata,
 *   id: "stations",
 * });
 * ```
 */
export function createServiceRef<T>(input: CreateServiceRefInput): ServiceRef<T> {
  return serviceRef<T>({ ...input, what: "createServiceRef" });
}

function serviceRef<T>({
  plugin,
  id: localId,
  what,
}: CreateServiceRefInput & { what: string }): ServiceRef<T> {
  const id = declaredId({ plugin, id: localId, what });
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
export function createHostServiceRef<T>(
  input: CreateServiceRefInput,
): ServiceRef<T> {
  return { ...serviceRef<T>({ ...input, what: "createHostServiceRef" }), scope: "host" };
}
