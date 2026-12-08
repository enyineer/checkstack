import { usePluginClient } from "@checkstack/frontend-api";
import { TracestreamApi } from "@checkstack/tracestream-common";
import { formatNumber } from "@checkstack/ui";

/**
 * "trace streams" count on the Explore > Signals landing card
 * (`IaLandingStatSlot`): the trace streams the caller can read. Renders
 * nothing while loading or on error.
 */
export function TraceStreamsLandingStat() {
  const client = usePluginClient(TracestreamApi);
  const { data } = client.listStreams.useQuery();
  if (!data) return null;
  const count = data.streams.length;
  return (
    <span className="mr-3 inline-block">
      {formatNumber(count)} trace {count === 1 ? "stream" : "streams"}
    </span>
  );
}
