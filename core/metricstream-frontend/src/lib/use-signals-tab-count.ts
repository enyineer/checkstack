import { useMemo } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { MetricstreamApi } from "@checkstack/metricstream-common";
import {
  toSignalsTabCount,
  type SignalsTabCount,
  type SignalsTabCountArgs,
} from "@checkstack/telemetry-common";
import { toMetricStreamScope } from "./signals-tab.logic";

/**
 * Count for the Signals tab: what the tab shows in the selected time range,
 * from ONE set-based `countSeriesAcrossStreams` read over the readable streams in scope
 * (the stream and system chips and the top-bar environment). Lazy: the shell
 * passes `enabled: false` until it wants this tab counted.
 */
export function useMetricsTabCount({
  filters,
  from,
  to,
  environmentId,
  enabled,
}: SignalsTabCountArgs): SignalsTabCount | undefined {
  const client = usePluginClient(MetricstreamApi);
  const input = useMemo(
    () => ({
      ...toMetricStreamScope({ filters, environmentId }),
      from: new Date(from),
      to: new Date(to),
    }),
    [filters, environmentId, from, to],
  );
  // A tab-badge count: an unavailable count shows no badge (never a zero).
  const read = client.countSeriesAcrossStreams.useGatedQuery(input, {
    enabled,
    placeholderData: (previous) => previous,
  });
  return toSignalsTabCount({ result: readyData(read) });
}
