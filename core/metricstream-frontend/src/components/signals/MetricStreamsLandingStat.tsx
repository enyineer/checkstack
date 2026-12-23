import { loadErrorText } from "@checkstack/common";
import { useGlobalScope, usePluginClient } from "@checkstack/frontend-api";
import { MetricstreamApi } from "@checkstack/metricstream-common";
import { filterStreamsByEnvironment } from "@checkstack/telemetry-common";
import { formatNumber } from "@checkstack/ui";

/**
 * "metric streams" count on the Explore > Signals landing card
 * (`IaLandingStatSlot`): the metric streams the caller can read, narrowed to the
 * selected environment (streams without an environment always count). Renders
 * nothing while loading or when denied, and a "could not be loaded" line on
 * error.
 */
export function MetricStreamsLandingStat() {
  const client = usePluginClient(MetricstreamApi);
  const { environmentId } = useGlobalScope();
  const read = client.listStreams.useGatedQuery();
  // A failed count says so instead of vanishing (or reading as zero).
  if (read.state === "error") {
    return (
      <span className="mr-3 inline-block text-muted-foreground">
        {loadErrorText({ thing: "the metric streams" })}
      </span>
    );
  }
  if (read.state !== "ready") return null;
  const count = filterStreamsByEnvironment({
    streams: read.data.streams,
    environmentId,
  }).length;
  return (
    <span className="mr-3 inline-block">
      {formatNumber(count)} metric {count === 1 ? "stream" : "streams"}
    </span>
  );
}
