import type { ClientDefinition, InferClient } from "@checkstack/common";

/**
 * A cross-plugin client the plugin can live without. Wrap the target plugin's
 * API in `optional(...)` in `registerInit({ clients })`: the client is then
 * `undefined` when that plugin is not installed on this instance, instead of
 * failing the boot.
 */
export interface OptionalClient<
  TDefinition extends ClientDefinition = ClientDefinition,
> {
  readonly optional: true;
  readonly definition: TDefinition;
}

/** Mark a cross-plugin client as optional. See {@link OptionalClient}. */
export function optional<TDefinition extends ClientDefinition>(
  definition: TDefinition,
): OptionalClient<TDefinition> {
  return { optional: true, definition };
}

/** What `registerInit({ clients })` accepts: name -> API (or optional API). */
export type ClientsSpec = Record<
  string,
  ClientDefinition | OptionalClient
>;

/** The typed clients a plugin receives in `init` / `afterPluginsReady`. */
export type ResolvedClients<TSpec extends ClientsSpec> = {
  [K in keyof TSpec]: TSpec[K] extends OptionalClient<infer D>
    ? InferClient<D> | undefined
    : TSpec[K] extends ClientDefinition
      ? InferClient<TSpec[K]>
      : never;
};

/** Narrow a `clients` entry to its optional wrapper. */
export function isOptionalClient(
  entry: ClientDefinition | OptionalClient,
): entry is OptionalClient {
  return "optional" in entry && entry.optional === true;
}

/** The definition behind a `clients` entry, optional or not. */
export function clientDefinitionOf(
  entry: ClientDefinition | OptionalClient,
): ClientDefinition {
  return isOptionalClient(entry) ? entry.definition : entry;
}
