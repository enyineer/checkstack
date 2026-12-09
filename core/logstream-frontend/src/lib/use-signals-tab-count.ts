import { useMemo } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { LogstreamApi } from "@checkstack/logstream-common";
import {
  toSignalsTabCount,
  type SignalsTabCount,
  type SignalsTabCountArgs,
} from "@checkstack/telemetry-common";
import { toStreamScope } from "./signals-tab.logic";

/**
 * Count for the Signals tab: what the tab shows in the selected time range,
 * from ONE set-based `countLogsAcrossStreams` read over the readable streams in scope
 * (the stream and system chips and the top-bar environment). Lazy: the shell
 * passes `enabled: false` until it wants this tab counted.
 */
export function useLogsTabCount({
  filters,
  from,
  to,
  environmentId,
  enabled,
}: SignalsTabCountArgs): SignalsTabCount | undefined {
  const client = usePluginClient(LogstreamApi);
  const input = useMemo(
    () => ({
      ...toStreamScope({ filters, environmentId }),
      from: new Date(from),
      to: new Date(to),
    }),
    [filters, environmentId, from, to],
  );
  const { data } = client.countLogsAcrossStreams.useQuery(input, {
    enabled,
    placeholderData: (previous) => previous,
  });
  return toSignalsTabCount({ result: data });
}
