import { useMemo } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import type { DataTableColumn } from "@checkstack/ui";
import {
  buildEnvironmentFilterOptions,
  environmentCellLabel,
  environmentFilterValue,
} from "./stream-environment.logic";

/**
 * The "Environment" column of the log, metric and trace stream management
 * lists, with its filter. One shared hook so the three lists cannot drift. The
 * filter starts on "all" and is NOT tied to the top-bar environment: a manager
 * must see every stream here. Streams without an environment apply everywhere
 * and are shown as "All environments" (filter option "No environment").
 */
export function useStreamEnvironmentColumn<TStream>({
  streams,
  getEnvironmentId,
}: {
  streams: readonly TStream[];
  getEnvironmentId: (stream: TStream) => string | null | undefined;
}): DataTableColumn<TStream> {
  const client = usePluginClient(CatalogApi);
  // Environment names only (a label lookup): no ready list = no names.
  const data = readyData(client.listEnvironments.useGatedQuery({}));
  return useMemo(() => {
    const environments = data ?? [];
    return {
      id: "environment",
      header: "Environment",
      desktopOnly: true,
      sortValue: (stream) =>
        environmentCellLabel({
          environmentId: getEnvironmentId(stream),
          environments,
        }).toLowerCase(),
      filterValue: (stream) =>
        environmentFilterValue({ environmentId: getEnvironmentId(stream) }),
      filterOptions: buildEnvironmentFilterOptions({
        environments,
        streamEnvironmentIds: streams.map((stream) => getEnvironmentId(stream)),
      }),
      cell: (stream) => (
        <span className="text-sm text-muted-foreground">
          {environmentCellLabel({
            environmentId: getEnvironmentId(stream),
            environments,
          })}
        </span>
      ),
    };
  }, [data, streams, getEnvironmentId]);
}
