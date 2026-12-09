import type {
  StatusPageScopeOptions,
  StatusPageScopeSourceMetadata,
} from "@checkstack/status-page-common";

/** Nothing to offer: the builder's pickers show their empty states. */
export const EMPTY_SCOPE_OPTIONS: StatusPageScopeOptions = {
  systems: [],
  groups: [],
  environments: [],
};

/**
 * Concatenates the partial scope options every contributor returned, in
 * contribution order. A list a contributor omits contributes nothing.
 */
export function mergeScopeOptions({
  parts,
}: {
  parts: ReadonlyArray<Partial<StatusPageScopeOptions>>;
}): StatusPageScopeOptions {
  return {
    systems: parts.flatMap((part) => part.systems ?? []),
    groups: parts.flatMap((part) => part.groups ?? []),
    environments: parts.flatMap((part) => part.environments ?? []),
    systemAccess: parts.find((part) => part.systemAccess)?.systemAccess,
  };
}

/** The scope loaders contributed through `StatusPageScopeSourceSlot`. */
export function collectScopeLoaders({
  extensions,
}: {
  extensions: ReadonlyArray<{ metadata?: StatusPageScopeSourceMetadata }>;
}): Array<StatusPageScopeSourceMetadata["loadScopeOptions"]> {
  return extensions.flatMap((extension) =>
    extension.metadata?.loadScopeOptions
      ? [extension.metadata.loadScopeOptions]
      : [],
  );
}
