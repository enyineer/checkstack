import React from "react";
import { AuthApi } from "@checkstack/auth-common";
import type { ResourceType } from "@checkstack/common";
import { usePluginClient } from "@checkstack/frontend-api";
import { ResourcePicker, type ResourcePage, type SelectedResource } from "@checkstack/ui";

import { resourceNoun } from "./ResourceField.logic";

/** Page size of one picker search. */
const PICK_PAGE_SIZE = 20;

export interface PickResourcesSourceArgs {
  /** The branded type from the owner's `*-common` (`catalogResourceTypes.system`). */
  resourceType: ResourceType | string;
  /** `read`: point at a resource; `manage`: the caller must be able to change it. */
  action: "read" | "manage";
  /** Ids the form rules out (the edited object itself, already linked ones). */
  excludeIds?: readonly string[];
}

/**
 * The `search` / `resolveSelected` pair of a `ResourcePicker`, served by the
 * caller-scoped `auth.pickResources`: the server searches, pages and filters
 * by what the signed-in user may use at `action`. ONE source for every picker
 * of an entity id (`field.resource`, incident/maintenance systems, dependency
 * targets, ...), so they cannot disagree about what is offered.
 */
export function usePickResourcesSource({
  resourceType,
  action,
  excludeIds,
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

  const search = React.useCallback(
    async ({ query, offset }: { query: string; offset: number }) => {
      const page = await clientRef.current.pickResources.call({
        resourceType,
        action,
        query,
        offset,
        limit: PICK_PAGE_SIZE,
        excludeIds: excludeKey === "" ? [] : excludeKey.split(" "),
      });
      return { items: page.items, hasMore: page.hasMore };
    },
    [resourceType, action, excludeKey],
  );
  const resolveSelected = React.useCallback(
    async (ids: string[]) => {
      const page = await clientRef.current.pickResources.call({
        resourceType,
        action,
        limit: 1,
        selectedIds: ids,
      });
      return page.selected;
    },
    [resourceType, action],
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
  "aria-describedby"?: string;
  onBlur?: () => void;
}

export interface ScopedSingleResourcePickerProps extends ScopedResourcePickerBaseProps {
  multiple?: false;
  value: string | undefined;
  onChange: (next: string | undefined) => void;
}

export interface ScopedMultipleResourcePickerProps extends ScopedResourcePickerBaseProps {
  multiple: true;
  value: readonly string[];
  onChange: (next: string[]) => void;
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
  const { resourceType, action, excludeIds, noun, ...rest } = props;
  const source = usePickResourcesSource({ resourceType, action, excludeIds });
  const common = {
    id: rest.id,
    noun: noun ?? resourceNoun(resourceType),
    placeholder: rest.placeholder,
    disabled: rest.disabled,
    invalid: rest.invalid,
    "aria-describedby": rest["aria-describedby"],
    onBlur: rest.onBlur,
    search: source.search,
    resolveSelected: source.resolveSelected,
  };
  if (props.multiple) {
    const { onChange } = props;
    return (
      <ResourcePicker
        {...common}
        multiple
        value={props.value}
        onChange={(next) => onChange(Array.isArray(next) ? next : next ? [next] : [])}
      />
    );
  }
  const { onChange } = props;
  return (
    <ResourcePicker
      {...common}
      value={props.value ?? ""}
      onChange={(next) => onChange(typeof next === "string" && next !== "" ? next : undefined)}
    />
  );
};
