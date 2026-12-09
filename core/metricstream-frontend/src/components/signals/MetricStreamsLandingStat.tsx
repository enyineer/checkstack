import { useGlobalScope, usePluginClient } from "@checkstack/frontend-api";
import { MetricstreamApi } from "@checkstack/metricstream-common";
import { filterStreamsByEnvironment } from "@checkstack/telemetry-common";
import { formatNumber } from "@checkstack/ui";

/**
 * "metric streams" count on the Explore > Signals landing card
 * (`IaLandingStatSlot`): the metric streams the caller can read, narrowed to the
 * selected environment (streams without an environment always count). Renders
 * nothing while loading or on error.
 */
export function MetricStreamsLandingStat() {
  const client = usePluginClient(MetricstreamApi);
  const { environmentId } = useGlobalScope();
  const { data } = client.listStreams.useQuery();
  if (!data) return null;
  const count = filterStreamsByEnvironment({
    streams: data.streams,
    environmentId,
  }).length;
  return (
    <span className="mr-3 inline-block">
      {formatNumber(count)} metric {count === 1 ? "stream" : "streams"}
    </span>
  );
}
