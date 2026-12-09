import { useMemo } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { TracestreamApi } from "@checkstack/tracestream-common";
import {
  toSignalsTabCount,
  type SignalsTabCount,
  type SignalsTabCountArgs,
} from "@checkstack/telemetry-common";
import { toTraceStreamScope } from "./signals-tab.logic";

/**
 * Count for the Signals tab: what the tab shows in the selected time range,
 * from ONE set-based `countTracesAcrossStreams` read over the readable streams in scope
 * (the stream and system chips and the top-bar environment). Lazy: the shell
 * passes `enabled: false` until it wants this tab counted.
 */
export function useTracesTabCount({
  filters,
  from,
  to,
  environmentId,
  enabled,
}: SignalsTabCountArgs): SignalsTabCount | undefined {
  const client = usePluginClient(TracestreamApi);
  const input = useMemo(
    () => ({
      ...toTraceStreamScope({ filters, environmentId }),
      from: new Date(from),
      to: new Date(to),
    }),
    [filters, environmentId, from, to],
  );
  const { data } = client.countTracesAcrossStreams.useQuery(input, {
    enabled,
    placeholderData: (previous) => previous,
  });
  return toSignalsTabCount({ result: data });
}
