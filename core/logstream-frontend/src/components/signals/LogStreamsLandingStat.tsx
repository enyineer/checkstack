import { usePluginClient } from "@checkstack/frontend-api";
import { LogstreamApi } from "@checkstack/logstream-common";
import { formatNumber } from "@checkstack/ui";

/**
 * "log streams" count on the Explore > Signals landing card
 * (`IaLandingStatSlot`): the log streams the caller can read. Renders
 * nothing while loading or on error.
 */
export function LogStreamsLandingStat() {
  const client = usePluginClient(LogstreamApi);
  const { data } = client.listStreams.useQuery();
  if (!data) return null;
  const count = data.streams.length;
  return (
    <span className="mr-3 inline-block">
      {formatNumber(count)} log {count === 1 ? "stream" : "streams"}
    </span>
  );
}
