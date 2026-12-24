import { resolveRoute } from "@checkstack/common";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  TracestreamApi,
  tracestreamRoutes,
  type TraceStreamSummary,
} from "@checkstack/tracestream-common";
import { StreamListPage, type StreamListFact } from "@checkstack/telemetry-frontend";
import { Waypoints } from "lucide-react";
import { CreateStreamDialog } from "../components/CreateStreamDialog";

const FACTS: readonly StreamListFact<TraceStreamSummary>[] = [
  {
    id: "traces",
    header: "Traces (24h)",
    value: (s) => s.traces24h,
    priority: "medium",
    width: "8rem",
  },
  {
    id: "errors",
    header: "Traces with errors (24h)",
    value: (s) => s.errorTraces24h,
    tone: (s) => (s.errorTraces24h > 0 ? "danger" : "neutral"),
    priority: "high",
    card: true,
    width: "12rem",
  },
  {
    id: "services",
    header: "Services",
    value: (s) => s.serviceCount,
    priority: "low",
    width: "7rem",
  },
];

/** Settings > Telemetry > Trace streams. The page itself is shared by the three kinds. */
export function TraceStreamListPage() {
  const client = usePluginClient(TracestreamApi);
  const accessApi = useApi(accessApiRef);
  const { allowed: canCreate } = accessApi.useProcedureAccess(
    TracestreamApi.contract.createStream,
  );
  const catalog = usePluginClient(CatalogApi);

  return (
    <StreamListPage
      signal="traces"
      icon={<Waypoints className="h-8 w-8" />}
      // Any stream's activity refreshes the whole list.
      streams={client.listStreams.useGatedQuery({}, { signalScope: "plugin" })}
      // One read for every row, so no row fetches its own numbers.
      summaries={client.listStreamSummaries.useGatedQuery({}, { signalScope: "plugin" })}
      environments={readyData(catalog.listEnvironments.useGatedQuery({}))}
      canCreate={canCreate}
      detailHref={({ streamId }) =>
        resolveRoute(tracestreamRoutes.routes.detail, { streamId })
      }
      facts={FACTS}
      createDialog={(dialog) => <CreateStreamDialog {...dialog} />}
    />
  );
}
