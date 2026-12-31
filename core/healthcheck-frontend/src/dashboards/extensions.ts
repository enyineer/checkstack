import { Activity, HeartPulse } from "lucide-react";
import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/healthcheck-common";
import { defineDashboardDataSource } from "@checkstack/dashboards-common";
import { CatalogApi } from "@checkstack/catalog-common";
import { TriageApi } from "@checkstack/triage-common";
import {
  HealthCheckApi,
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

const scope = extensionScope({ plugin: pluginMetadata });

/** `healthcheck.metrics`: latency / success rate / run counts over time. */
export const healthMetricsDataSource =
  defineDashboardDataSource<HealthMetricsQuery>({
    scope,
    spec: healthMetricsDataSourceSpec,
    icon: Activity,
    defaultQuery: () => ({ configurationId: "", metric: "latencyAvg" }),
    describeQuery: (query) => describeMetricsQuery({ query }),
    useQueryData: useHealthMetricsData,
    optionalReads: [
      HealthCheckApi.contract.getAggregatedHistory,
      HealthCheckApi.contract.getSystemHealthOverview,
      CatalogApi.contract.listSystemEnvironments,
    ],
    loadEditor: () =>
      import("./HealthMetricsQueryEditor").then((m) => ({
        default: m.HealthMetricsQueryEditor,
      })),
  });

/** `healthcheck.status`: current status of the system and each check. */
export const healthStatusDataSource =
  defineDashboardDataSource<HealthStatusQuery>({
    scope,
    spec: healthStatusDataSourceSpec,
    icon: HeartPulse,
    defaultQuery: () => ({ includeSystemRow: true }),
    describeQuery: (query) => describeStatusQuery({ query }),
    useQueryData: useHealthStatusData,
    optionalReads: [
      HealthCheckApi.contract.getSystemHealthStatus,
      TriageApi.contract.getIssues,
      CatalogApi.contract.getSystem,
    ],
    loadEditor: () =>
      import("./HealthStatusQueryEditor").then((m) => ({
        default: m.HealthStatusQueryEditor,
      })),
  });
