import { resolveRoute } from "@checkstack/common";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  LogstreamApi,
  logstreamRoutes,
  type LogStreamSummary,
} from "@checkstack/logstream-common";
import { StreamListPage, type StreamListFact } from "@checkstack/telemetry-frontend";
import { ScrollText } from "lucide-react";
import { CreateStreamDialog } from "../components/CreateStreamDialog";

const FACTS: readonly StreamListFact<LogStreamSummary>[] = [
  {
    id: "errors24h",
    header: "Errors (24h)",
    value: (s) => s.last24hErrorCount,
    tone: (s) => (s.last24hErrorCount > 0 ? "danger" : "neutral"),
    priority: "high",
    card: true,
    width: "8rem",
  },
  {
    id: "warnings24h",
    header: "Warnings (24h)",
    value: (s) => s.last24hWarnCount,
    tone: (s) => (s.last24hWarnCount > 0 ? "warning" : "neutral"),
    priority: "medium",
    width: "8rem",
  },
  {
    id: "patterns",
    header: "Patterns",
    value: (s) => s.patternCount,
    priority: "low",
    width: "6rem",
  },
];

/** Settings > Telemetry > Log streams. The page itself is shared by the three kinds. */
export function LogStreamListPage() {
  const client = usePluginClient(LogstreamApi);
  const accessApi = useApi(accessApiRef);
  const { allowed: canCreate } = accessApi.useProcedureAccess(
    LogstreamApi.contract.createStream,
  );
  const catalog = usePluginClient(CatalogApi);

  return (
    <StreamListPage
      signal="logs"
      icon={<ScrollText className="h-8 w-8" />}
      streams={client.listStreams.useGatedQuery({})}
      // One read for every row, so no row fetches its own numbers.
      summaries={client.listStreamSummaries.useGatedQuery({})}
      environments={readyData(catalog.listEnvironments.useGatedQuery({}))}
      canCreate={canCreate}
      detailHref={({ streamId }) =>
        resolveRoute(logstreamRoutes.routes.detail, { streamId })
      }
      facts={FACTS}
      createDialog={(dialog) => <CreateStreamDialog {...dialog} />}
    />
  );
}
