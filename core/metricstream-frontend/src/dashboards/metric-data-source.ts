import { LineChart } from "lucide-react";
import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/metricstream-common";
import { MetricstreamApi, metricDataSourceSpec } from "@checkstack/metricstream-common";
import { defineDashboardDataSource } from "@checkstack/dashboards-common";
import {
  defaultMetricQuery,
  describeMetricQuery,
  type MetricQuery,
} from "@checkstack/metricstream-common";
import { useMetricQueryData } from "./useMetricQueryData";

const scope = extensionScope({ plugin: pluginMetadata });

/**
 * `metricstream.metric` dashboard data source: a metric from one of the
 * system's linked metric streams, aggregated per bucket (optionally split by a
 * label). The editor loads lazily; the query hook is eager.
 */
export const metricDashboardDataSource = defineDashboardDataSource<MetricQuery>({
  scope,
  spec: metricDataSourceSpec,
  icon: LineChart,
  defaultQuery: () => defaultMetricQuery(),
  describeQuery: (query) => describeMetricQuery({ query }),
  useQueryData: useMetricQueryData,
  optionalReads: [
    MetricstreamApi.contract.getMetricBuckets,
    MetricstreamApi.contract.getMetricBucketsByLabel,
    MetricstreamApi.contract.listLabelKeys,
    MetricstreamApi.contract.listLabelValues,
    MetricstreamApi.contract.listMetricNames,
    MetricstreamApi.contract.listStreamsForSystem,
  ],
  loadEditor: () =>
    import("./MetricQueryEditor").then((m) => ({
      default: m.MetricQueryEditor,
    })),
});
