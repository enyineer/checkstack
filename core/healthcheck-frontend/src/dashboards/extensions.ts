import { Activity, HeartPulse } from "lucide-react";
import { defineDashboardDataSource } from "@checkstack/dashboards-common";
import {
  healthMetricsDataSourceSpec,
  healthStatusDataSourceSpec,
} from "@checkstack/healthcheck-common";
import {
  describeMetricsQuery,
  type HealthMetricsQuery,
} from "@checkstack/healthcheck-common";
import {
  describeStatusQuery,
  type HealthStatusQuery,
} from "@checkstack/healthcheck-common";
import { useHealthMetricsData } from "./useHealthMetricsData";
import { useHealthStatusData } from "./useHealthStatusData";

/** `healthcheck.metrics`: latency / success rate / run counts over time. */
export const healthMetricsDataSource =
  defineDashboardDataSource<HealthMetricsQuery>({
    spec: healthMetricsDataSourceSpec,
    icon: Activity,
    defaultQuery: () => ({ configurationId: "", metric: "latencyAvg" }),
    describeQuery: (query) => describeMetricsQuery({ query }),
    useQueryData: useHealthMetricsData,
    loadEditor: () =>
      import("./HealthMetricsQueryEditor").then((m) => ({
        default: m.HealthMetricsQueryEditor,
      })),
  });

/** `healthcheck.status`: current status of the system and each check. */
export const healthStatusDataSource =
  defineDashboardDataSource<HealthStatusQuery>({
    spec: healthStatusDataSourceSpec,
    icon: HeartPulse,
    defaultQuery: () => ({ includeSystemRow: true }),
    describeQuery: (query) => describeStatusQuery({ query }),
    useQueryData: useHealthStatusData,
    loadEditor: () =>
      import("./HealthStatusQueryEditor").then((m) => ({
        default: m.HealthStatusQueryEditor,
      })),
  });
