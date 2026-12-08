import { LineChart } from "lucide-react";
import { metricDataSourceSpec } from "@checkstack/metricstream-common";
import { defineDashboardDataSource } from "@checkstack/dashboards-common";
import {
  defaultMetricQuery,
  describeMetricQuery,
  type MetricQuery,
} from "@checkstack/metricstream-common";
import { useMetricQueryData } from "./useMetricQueryData";

/**
 * `metricstream.metric` dashboard data source: a metric from one of the
 * system's linked metric streams, aggregated per bucket (optionally split by a
 * label). The editor loads lazily; the query hook is eager.
 */
export const metricDashboardDataSource = defineDashboardDataSource<MetricQuery>({
  spec: metricDataSourceSpec,
  icon: LineChart,
  defaultQuery: () => defaultMetricQuery(),
  describeQuery: (query) => describeMetricQuery({ query }),
  useQueryData: useMetricQueryData,
  loadEditor: () =>
    import("./MetricQueryEditor").then((m) => ({
      default: m.MetricQueryEditor,
    })),
});
