import { ScrollText } from "lucide-react";
import { logsDataSourceSpec } from "@checkstack/logstream-common";
import { defineDashboardDataSource } from "@checkstack/dashboards-common";
import {
  defaultLogsQuery,
  describeLogsQuery,
  type LogsQuery,
} from "./logs-data-source.logic";
import { useLogsQueryData } from "./useLogsQueryData";

/**
 * `logstream.logs` - log lines, severity volume and top-pattern volume of a
 * log stream linked to the dashboard's system.
 */
export const logsDashboardDataSource = defineDashboardDataSource<LogsQuery>({
  spec: logsDataSourceSpec,
  icon: ScrollText,
  defaultQuery: () => defaultLogsQuery(),
  describeQuery: (query) => describeLogsQuery({ query }),
  useQueryData: useLogsQueryData,
  loadEditor: () =>
    import("./LogsQueryEditor").then((m) => ({ default: m.LogsQueryEditor })),
});
