import { useMemo } from "react";
import type { ListFactColumn } from "@checkstack/ui";
import {
  buildEnvironmentFilterOptions,
  environmentCellLabel,
  environmentFilterValue,
} from "../lib/stream-environment-column.logic";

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
  environments: environmentList,
}: {
  streams: readonly TStream[];
  getEnvironmentId: (stream: TStream) => string | null | undefined;
  /**
   * The environments to name (id + name), supplied by the stream plugin from
   * the catalog. `undefined` while the list is not ready: names are a label
   * lookup only, so no list = no names.
   */
  environments: readonly { id: string; name: string }[] | undefined;
}): ListFactColumn<TStream> {
  return useMemo(() => {
    const environments = environmentList ?? [];
    return {
      id: "environment",
      header: "Environment",
      priority: "low",
      card: true,
      width: "10rem",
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
  }, [environmentList, streams, getEnvironmentId]);
}
