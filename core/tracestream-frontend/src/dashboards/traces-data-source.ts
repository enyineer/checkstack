import { Waypoints } from "lucide-react";
import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/tracestream-common";
import { TracestreamApi, tracesDataSourceSpec } from "@checkstack/tracestream-common";
import { defineDashboardDataSource } from "@checkstack/dashboards-common";
import {
  defaultTracesQuery,
  describeTracesQuery,
  type TracesQuery,
} from "./traces-data-source.logic";
import { useTracesQueryData } from "./useTracesQueryData";

const scope = extensionScope({ plugin: pluginMetadata });

/**
 * `tracestream.traces` - span throughput, errors, error rate, latency and the
 * trace list of a trace stream linked to the dashboard's system.
 */
export const tracesDashboardDataSource = defineDashboardDataSource<TracesQuery>({
  scope,
  spec: tracesDataSourceSpec,
  icon: Waypoints,
  defaultQuery: () => defaultTracesQuery(),
  describeQuery: (query) => describeTracesQuery({ query }),
  useQueryData: useTracesQueryData,
  optionalReads: [
    TracestreamApi.contract.getOpBuckets,
    TracestreamApi.contract.listOperations,
    TracestreamApi.contract.listServices,
    TracestreamApi.contract.listStreamsForSystem,
    TracestreamApi.contract.searchTraces,
  ],
  loadEditor: () =>
    import("./TracesQueryEditor").then((m) => ({
      default: m.TracesQueryEditor,
    })),
});
