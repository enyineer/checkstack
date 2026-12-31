import { ScrollText } from "lucide-react";
import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/logstream-common";
import { LogstreamApi, logsDataSourceSpec } from "@checkstack/logstream-common";
import { defineDashboardDataSource } from "@checkstack/dashboards-common";
import {
  defaultLogsQuery,
  describeLogsQuery,
  type LogsQuery,
} from "./logs-data-source.logic";
import { useLogsQueryData } from "./useLogsQueryData";

const scope = extensionScope({ plugin: pluginMetadata });

/**
 * `logstream.logs` - log lines, severity volume and top-pattern volume of a
 * log stream linked to the dashboard's system.
 */
export const logsDashboardDataSource = defineDashboardDataSource<LogsQuery>({
  scope,
  spec: logsDataSourceSpec,
  icon: ScrollText,
  defaultQuery: () => defaultLogsQuery(),
  describeQuery: (query) => describeLogsQuery({ query }),
  useQueryData: useLogsQueryData,
  optionalReads: [
    LogstreamApi.contract.getPatternBuckets,
    LogstreamApi.contract.getSeverityBuckets,
    LogstreamApi.contract.listPatterns,
    LogstreamApi.contract.listStreamsForSystem,
    LogstreamApi.contract.searchEvents,
  ],
  loadEditor: () =>
    import("./LogsQueryEditor").then((m) => ({ default: m.LogsQueryEditor })),
});
