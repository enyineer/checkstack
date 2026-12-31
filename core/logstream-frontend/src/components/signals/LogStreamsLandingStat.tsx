import { useGlobalScope, usePluginClient } from "@checkstack/frontend-api";
import { LogstreamApi } from "@checkstack/logstream-common";
import { filterStreamsByEnvironment } from "@checkstack/telemetry-common";
import { formatNumber } from "@checkstack/ui";

/**
 * "log streams" count on the Explore > Signals landing card
 * (`IaLandingStatSlot`): the log streams the caller can read, narrowed to the
 * selected environment (streams without an environment always count). Renders
 * nothing while loading or on error.
 */
export function LogStreamsLandingStat() {
  const client = usePluginClient(LogstreamApi);
  const { environmentId } = useGlobalScope();
  const read = client.listStreams.useGatedQuery();
  if (read.state !== "ready") return null;
  const count = filterStreamsByEnvironment({
    streams: read.data.streams,
    environmentId,
  }).length;
  return (
    <span className="mr-3 inline-block">
      {formatNumber(count)} log {count === 1 ? "stream" : "streams"}
    </span>
  );
}
