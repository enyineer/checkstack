import { useMemo } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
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
 * (the stream and system chips and the top-bar environment). The shell
 * counts every readable tab on load, so this read runs up front.
 */
export function useTracesTabCount({
  filters,
  from,
  to,
  environmentId,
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
  const read = client.countTracesAcrossStreams.useGatedQuery(input, {
    keepPrevious: true,
  });
  // A badge count, not an empty state: an unread count shows no badge.
  return toSignalsTabCount({
    result: readyData(read),
    total: { singular: "trace" },
    problems: { singular: "with errors", plural: "with errors" },
  });
}
