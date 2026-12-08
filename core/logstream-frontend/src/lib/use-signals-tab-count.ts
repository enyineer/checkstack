import { usePluginClient } from "@checkstack/frontend-api";
import { LogstreamApi } from "@checkstack/logstream-common";
import type { SignalsTabCount } from "@checkstack/telemetry-common";
import { logsTabCount } from "./signals-tab.logic";

/**
 * Count for the Signals tab: ONE batched `listStreamSummaries` read (RLAC
 * filtered), shared with the streams list through the query cache.
 */
export function useLogsTabCount(): SignalsTabCount | undefined {
  const client = usePluginClient(LogstreamApi);
  const { data } = client.listStreamSummaries.useQuery({});
  return data ? logsTabCount({ summaries: data.summaries }) : undefined;
}
