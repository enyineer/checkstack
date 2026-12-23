import React from "react";
import { AuthApi } from "@checkstack/auth-common";
import type { ResourceType } from "@checkstack/common";
import {
  readyData,
  useGatedCustomQuery,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  ResourcePicker,
  useDefinitionName,
  type ResourcePage,
  type SelectedResource,
} from "@checkstack/ui";

import { resourceNoun } from "./ResourceField.logic";

/** Page size of one picker search. */
const PICK_PAGE_SIZE = 20;

export interface PickResourcesSourceArgs {
  /** The branded type from the owner's `*-common` (`catalogResourceTypes.system`). */
  resourceType: ResourceType | string;
  /**
   * `read`: point at a resource; `operate`: the caller must be able to respond
   * to it (report an incident); `manage`: to change it. Use the level the
   * backend checks, or the picker hides what a save would accept.
   */
  action: "read" | "operate" | "manage";
  /** Ids the form rules out (the edited object itself, already linked ones). */
  excludeIds?: readonly string[];
  /**
   * Only offer resources linked to these parents (a `field.resource` with
   * `within`); `[]` offers nothing. Omit to search the whole type.
   */
  withinParentIds?: readonly string[];
}

/**
 * The `search` / `resolveSelected` pair of a `ResourcePicker`, served by the
 * caller-scoped `auth.pickResources`: the server searches, pages and filters
 * by what the signed-in user may use at `action`. ONE source for every picker
 * of an entity id (`field.resource`, incident/maintenance systems, dependency
 * targets, ...), so they cannot disagree about what is offered.
 */
/** The `withinParentIds` input for a sorted, space-joined key (see below). */
export function withinInput(
  withinKey: string | undefined,
): { withinParentIds?: string[] } {
  if (withinKey === undefined) return {};
  return { withinParentIds: withinKey === "" ? [] : withinKey.split(" ") };
}

export function usePickResourcesSource({
  resourceType,
  action,
  excludeIds,
  withinParentIds,
}: PickResourcesSourceArgs): {
  search: (args: { query: string; offset: number }) => Promise<ResourcePage>;
  resolveSelected: (ids: string[]) => Promise<SelectedResource[]>;
} {
  const client = usePluginClient(AuthApi);
  // The picker re-runs its lookups when these callbacks change, so they are
  // keyed on the inputs only; the client is read through a ref.
  const clientRef = React.useRef(client);
  clientRef.current = client;
  const excludeKey = [...(excludeIds ?? [])].toSorted().join(" ");
  // `undefined` (no parent filter) and `[]` (nothing picked yet) differ.
  const withinKey =
    withinParentIds === undefined ? undefined : [...withinParentIds].toSorted().join(" ");

  const search = React.useCallback(
    async ({ query, offset }: { query: string; offset: number }) => {
      const page = await clientRef.current.pickResources.call({
        resourceType,
        action,
        query,
        offset,
        limit: PICK_PAGE_SIZE,
        excludeIds: excludeKey === "" ? [] : excludeKey.split(" "),
        ...withinInput(withinKey),
      });
      return { items: page.items, hasMore: page.hasMore };
    },
    [resourceType, action, excludeKey, withinKey],
  );
  const resolveSelected = React.useCallback(
    async (ids: string[]) => {
      const page = await clientRef.current.pickResources.call({
        resourceType,
        action,
        limit: 1,
        selectedIds: ids,
        ...withinInput(withinKey),
      });
      return page.selected;
    },
    [resourceType, action, withinKey],
  );
  return { search, resolveSelected };
}

interface ScopedResourcePickerBaseProps extends PickResourcesSourceArgs {
  id?: string;
  /** Singular noun for the placeholder and empty state; derived from the type by default. */
  noun?: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  /** Accessible name of the search field, when no `<label>` names it. */
  ariaLabel?: string;
  ariaDescribedBy?: string;
  onBlur?: () => void;
}

export interface ScopedSingleResourcePickerProps extends ScopedResourcePickerBaseProps {
  mode?: "single";
  /** `null` while nothing is selected. */
  value: string | null;
  onValueChange: (value: string | null) => void;
}

export interface ScopedMultipleResourcePickerProps extends ScopedResourcePickerBaseProps {
  mode: "multiple";
  value: readonly string[];
  onValueChange: (value: string[]) => void;
}

export type ScopedResourcePickerProps =
  | ScopedSingleResourcePickerProps
  | ScopedMultipleResourcePickerProps;

/**
 * A searchable picker over the resources of one type the signed-in user may
 * use at `action` (their global rule or team grants), paged on the server. An
 * existing selection the user can no longer pick stays visible as "No longer
 * accessible" (the `keepIds` behaviour), so editing never silently drops it.
 */
export const ScopedResourcePicker: React.FC<ScopedResourcePickerProps> = (props) => {
  const { resourceType, action, excludeIds, withinParentIds, noun, ...rest } = props;
  const source = usePickResourcesSource({ resourceType, action, excludeIds, withinParentIds });
  const typeName = useDefinitionName({ namespace: "resourceType", id: resourceType });
  const common = {
    id: rest.id,
    noun: noun ?? resourceNoun({ label: typeName.loading || !typeName.known ? undefined : typeName.label }),
    placeholder: rest.placeholder,
    disabled: rest.disabled,
    invalid: rest.invalid,
    ariaLabel: rest.ariaLabel,
    ariaDescribedBy: rest.ariaDescribedBy,
    onBlur: rest.onBlur,
    search: source.search,
    resolveSelected: source.resolveSelected,
  };
  if (props.mode === "multiple") {
    return (
      <ResourcePicker
        {...common}
        mode="multiple"
        value={props.value}
        onValueChange={props.onValueChange}
      />
    );
  }
  return (
    <ResourcePicker
      {...common}
      value={props.value}
      onValueChange={props.onValueChange}
    />
  );
};

/** Most ids `auth.pickResources` resolves in one call. */
const RESOLVE_CHUNK = 100;

/**
 * Resolve names in chunks the endpoint accepts; ids the caller may not read
 * (name `null`) are left out, so the row falls back to its own label.
 */
export async function resolveNamesInChunks({
  ids,
  resolve,
}: {
  ids: readonly string[];
  resolve: (chunk: string[]) => Promise<Array<{ id: string; name: string | null }>>;
}): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  for (let start = 0; start < ids.length; start += RESOLVE_CHUNK) {
    const resolved = await resolve(ids.slice(start, start + RESOLVE_CHUNK));
    for (const resource of resolved) {
      if (resource.name !== null) names.set(resource.id, resource.name);
    }
  }
  return names;
}

/**
 * Display names of some resources of one type, resolved caller-scoped through
 * `auth.pickResources` (a name comes back only when the caller may read the
 * resource). For rows that reference resources by id (a dependency's other
 * system), so a page never loads every resource just to name a few.
 */
/** The procedures {@link useResourceNames} (and the scoped picker) read. */
export const resourceNamesReads = [AuthApi.contract.pickResources] as const;

export function useResourceNames({
  resourceType,
  ids,
}: {
  resourceType: ResourceType | string;
  ids: readonly string[];
}): { names: ReadonlyMap<string, string>; isLoading: boolean } {
  const client = usePluginClient(AuthApi);
  const unique = [...new Set(ids)].toSorted();
  const read = useGatedCustomQuery({
    reads: client.pickResources.procedure,
    gateInput: { resourceType, action: "read" },
    queryKey: ["auth", "resourceNames", resourceType, unique],
    enabled: unique.length > 0,
    queryFn: () =>
      resolveNamesInChunks({
        ids: unique,
        resolve: async (chunk) => {
          const page = await client.pickResources.call({
            resourceType,
            action: "read",
            limit: 1,
            selectedIds: chunk,
          });
          return page.selected;
        },
      }),
  });
  // Names only label ids: without them (failed, denied) the ids show.
  return {
    names: readyData(read) ?? EMPTY_NAMES,
    isLoading: unique.length > 0 && read.state === "loading",
  };
}

const EMPTY_NAMES: ReadonlyMap<string, string> = new Map();
