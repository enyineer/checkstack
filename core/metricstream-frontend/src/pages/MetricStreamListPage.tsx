import { resolveRoute } from "@checkstack/common";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  MetricstreamApi,
  metricstreamRoutes,
  type MetricStreamSummary,
} from "@checkstack/metricstream-common";
import { STREAM_FACT_LABELS } from "@checkstack/telemetry-common";
import { StreamListPage, type StreamListFact } from "@checkstack/telemetry-frontend";
import { formatNumber } from "@checkstack/ui";
import { Gauge } from "lucide-react";
import { CreateStreamDialog } from "../components/CreateStreamDialog";
import { currentValuesPerMinute } from "../lib/current-rate";
import { seriesUsageRatio, seriesUsageTone } from "../lib/usage-tone";

const FACTS: readonly StreamListFact<MetricStreamSummary>[] = [
  {
    id: "rate",
    header: STREAM_FACT_LABELS.valuesPerMinute,
    value: (s) => currentValuesPerMinute({ activity: s }),
    priority: "medium",
    width: "9rem",
  },
  {
    id: "series",
    header: "Series used",
    value: seriesUsageRatio,
    text: (s) => `${formatNumber(s.seriesCount)} / ${formatNumber(s.seriesCap)}`,
    tone: (s) => {
      const tone = seriesUsageTone(seriesUsageRatio(s));
      return tone === "danger" || tone === "warning" ? tone : "neutral";
    },
    priority: "low",
    width: "10rem",
  },
  {
    id: "dropped",
    header: "Series not stored",
    value: (s) => s.droppedSeriesCount,
    tone: (s) => (s.droppedSeriesCount > 0 ? "danger" : "neutral"),
    priority: "high",
    card: true,
    width: "9rem",
  },
];

/** Settings > Telemetry > Metric streams. The page itself is shared by the three kinds. */
export function MetricStreamListPage() {
  const client = usePluginClient(MetricstreamApi);
  const accessApi = useApi(accessApiRef);
  const { allowed: canCreate } = accessApi.useProcedureAccess(
    MetricstreamApi.contract.createStream,
  );
  const catalog = usePluginClient(CatalogApi);

  return (
    <StreamListPage
      signal="metrics"
      icon={<Gauge className="h-8 w-8" />}
      streams={client.listStreams.useGatedQuery({})}
      // One read for every row, so no row fetches its own numbers.
      summaries={client.listStreamSummaries.useGatedQuery({})}
      environments={readyData(catalog.listEnvironments.useGatedQuery({}))}
      canCreate={canCreate}
      detailHref={({ streamId }) =>
        resolveRoute(metricstreamRoutes.routes.detail, { streamId })
      }
      facts={FACTS}
      createDialog={(dialog) => <CreateStreamDialog {...dialog} />}
    />
  );
}
