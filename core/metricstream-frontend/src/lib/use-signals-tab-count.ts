import { usePluginClient } from "@checkstack/frontend-api";
import { MetricstreamApi } from "@checkstack/metricstream-common";
import type { SignalsTabCount } from "@checkstack/telemetry-common";
import { metricsTabCount } from "./signals-tab.logic";

/**
 * Count for the Signals tab: ONE batched `listStreamSummaries` read (RLAC
 * filtered), shared with the streams list through the query cache.
 */
export function useMetricsTabCount(): SignalsTabCount | undefined {
  const client = usePluginClient(MetricstreamApi);
  const { data } = client.listStreamSummaries.useQuery({});
  return data ? metricsTabCount({ summaries: data.summaries }) : undefined;
}
