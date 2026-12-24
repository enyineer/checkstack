import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import { ResourcePicker } from "@checkstack/ui";
import { grantSearchPage } from "./ResourcePickerCombobox.logic";

export interface ResourcePickerComboboxProps {
  /** Qualified resource type to search within (e.g. "catalog.system"). */
  resourceType: string;
  /** Called when a resource is picked. The picker clears itself afterwards. */
  onSelect: (resource: { id: string; name: string }) => void;
  /** Ids already granted - filtered out of results. */
  excludeIds: string[];
  disabled?: boolean;
  /** What is picked, in the singular: "system". Default "resource". */
  noun?: string;
  /**
   * Only offer resources the caller may SHARE with other teams (an Owner of the
   * resource, or an administrator). Without it the picker searches every
   * resource, which only an administrator is allowed to do.
   */
  shareableOnly?: boolean;
}

/**
 * The grant picker of the Teams page: the SHARED `ResourcePicker` UI over the
 * grant-search endpoints (`searchResources` for an administrator,
 * `searchShareableResources` for a resource Owner). Those endpoints answer
 * "what may this team be granted", which is a different question than the
 * caller-scoped `pickResources` behind every form field, so the search source
 * differs while the control is the same one. Picking a resource calls
 * `onSelect` and leaves the picker empty for the next grant.
 */
export const ResourcePickerCombobox: React.FC<ResourcePickerComboboxProps> = ({
  resourceType,
  onSelect,
  excludeIds,
  disabled,
  noun,
  shareableOnly = false,
}) => {
  const authClient = usePluginClient(AuthApi);
  const names = React.useRef(new Map<string, string>());
  const excludeKey = excludeIds.toSorted().join(" ");

  const search = React.useCallback(
    async ({ query, offset }: { query: string; offset: number }) => {
      const endpoint = shareableOnly
        ? authClient.searchShareableResources
        : authClient.searchResources;
      const { results } = await endpoint.call({ resourceType, query, limit: 50 });
      const page = grantSearchPage({
        results,
        excludeIds: new Set(excludeKey ? excludeKey.split(" ") : []),
        offset,
      });
      for (const item of page.items) names.current.set(item.id, item.name);
      return page;
    },
    [authClient, resourceType, shareableOnly, excludeKey],
  );
  const resolveSelected = React.useCallback(
    async (ids: string[]) =>
      ids.map((id) => ({
        id,
        name: names.current.get(id) ?? null,
        accessible: true,
      })),
    [],
  );

  return (
    <div className="min-w-0 flex-1">
      <ResourcePicker
        // Remount per type so a search of the previous type never lingers.
        key={resourceType}
        value={null}
        onValueChange={(next) => {
          if (typeof next !== "string") return;
          onSelect({ id: next, name: names.current.get(next) ?? next });
        }}
        search={search}
        resolveSelected={resolveSelected}
        noun={noun}
        disabled={disabled || !resourceType}
      />
    </div>
  );
};
