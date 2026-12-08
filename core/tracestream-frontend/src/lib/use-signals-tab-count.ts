import { usePluginClient } from "@checkstack/frontend-api";
import { TracestreamApi } from "@checkstack/tracestream-common";
import type { SignalsTabCount } from "@checkstack/telemetry-common";
import { tracesTabCount } from "./signals-tab.logic";

/**
 * Count for the Signals tab: ONE batched `listStreamSummaries` read (RLAC
 * filtered), shared with the streams list through the query cache.
 */
export function useTracesTabCount(): SignalsTabCount | undefined {
  const client = usePluginClient(TracestreamApi);
  const { data } = client.listStreamSummaries.useQuery({});
  return data ? tracesTabCount({ summaries: data.summaries }) : undefined;
}
