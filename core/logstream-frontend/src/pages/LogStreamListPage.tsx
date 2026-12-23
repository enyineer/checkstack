import { resolveRoute, loadErrorText } from "@checkstack/common";
import { useState, type ReactNode } from "react";
import {
  useApi,
  usePluginClient,
  accessApiRef,
  readyData,
} from "@checkstack/frontend-api";
import {
  SettingsPageLayout,
  EmptyState,
  DataTable,
  Button,
  Skeleton,
  formatRelativeTime,
  statusKindStyles,
  cn,
  type DataTableColumn,
  QueryBoundary,
  NoValue,
} from "@checkstack/ui";
import { ScrollText, Plus } from "lucide-react";
import {
  LogstreamApi,
  type LogStream,
  type LogStreamSummary,
  logstreamRoutes,
} from "@checkstack/logstream-common";
import { useNavigate } from "react-router";
import { useStreamEnvironmentColumn } from "@checkstack/telemetry-frontend";
import { CatalogApi } from "@checkstack/catalog-common";
import { CreateStreamDialog } from "../components/CreateStreamDialog";

/** Stable accessor for the Environment column (a fresh closure would re-memo it). */
const getStreamEnvironmentId = (stream: LogStream) => stream.environmentId;

/**
 * Streams list. A read surface: the create action is gated on the
 * contract-derived `createStream` verdict, and the empty state coaches a new
 * user through shipping their first logs.
 */
export function LogStreamListPage() {
  const client = usePluginClient(LogstreamApi);
  const accessApi = useApi(accessApiRef);
  const navigate = useNavigate();
  const [createOpen, setCreateOpen] = useState(false);

  // These two are resource-agnostic (they span all streams and show per-row
  // activity). Their input names no stream, so ANY stream's activity signal
  // refreshes them without an opt-in; a detail query carries its streamId and
  // only refreshes for its own stream.
  const streamsRead = client.listStreams.useGatedQuery({});
  // Per-stream activity metrics in ONE batched, RLAC-filtered query (never a
  // per-row fetch); joined to the stream rows client-side by `id`.
  const summaries = client.listStreamSummaries.useGatedQuery({});
  const { allowed: canCreate } = accessApi.useProcedureAccess(
    LogstreamApi.contract.createStream,
  );

  const streams = readyData(streamsRead)?.streams ?? [];
  // Environment names only (a label lookup): no ready list = no names.
  const catalogClient = usePluginClient(CatalogApi);
  const environments = readyData(catalogClient.listEnvironments.useGatedQuery({}));
  const environmentColumn = useStreamEnvironmentColumn<LogStream>({
    streams,
    getEnvironmentId: getStreamEnvironmentId,
    environments,
  });
  const summaryById = new Map<string, LogStreamSummary>(
    (readyData(summaries)?.summaries ?? []).map((s) => [s.id, s]),
  );

  // Render a metric cell: skeleton while summaries load, else the value.
  const metricCell = (
    streamId: string,
    render: (summary: LogStreamSummary) => ReactNode,
  ): ReactNode => {
    const summary = summaryById.get(streamId);
    if (summary) return render(summary);
    if (summaries.state === "loading")
      return <Skeleton variant="text" className="h-4 w-10" />;
    // A failed / denied activity read is unknown, never "0".
    if (summaries.state === "error" || summaries.state === "denied") {
      return (
        <span
          className="text-sm text-muted-foreground"
          title={loadErrorText({ thing: "the activity" })}
        >
          <NoValue ariaLabel="Not known" />
        </span>
      );
    }
    return <span className="text-sm text-muted-foreground">0</span>;
  };

  const createButton = canCreate ? (
    <Button onClick={() => setCreateOpen(true)}>
      <Plus className="h-4 w-4" />
      New stream
    </Button>
  ) : undefined;

  const baseColumns: DataTableColumn<LogStream>[] = [
    {
      id: "name",
      header: "Name",
      sortValue: (s) => s.name.toLowerCase(),
      searchValue: (s) => s.name,
      cell: (s) => (
        <div className="min-w-0">
          <span className="block font-medium text-foreground">{s.name}</span>
          {s.description && (
            <span className="block text-xs text-muted-foreground line-clamp-1">
              {s.description}
            </span>
          )}
        </div>
      ),
    },
    {
      id: "lastReceived",
      header: "Last received",
      priority: "low",
      sortValue: (s) => {
        const at = summaryById.get(s.id)?.lastReceivedAt;
        return at ? new Date(at).getTime() : 0;
      },
      cell: (s) =>
        metricCell(s.id, (summary) => (
          <span className="text-sm text-muted-foreground tabular-nums">
            {summary.lastReceivedAt
              ? formatRelativeTime(summary.lastReceivedAt)
              : <NoValue word="Never" />}
          </span>
        )),
    },
    {
      id: "errors24h",
      header: "Errors (24h)",
      sortValue: (s) => summaryById.get(s.id)?.last24hErrorCount ?? 0,
      cell: (s) =>
        metricCell(s.id, (summary) => (
          <span
            className={cn(
              "text-sm tabular-nums",
              summary.last24hErrorCount > 0
                ? cn("font-medium", statusKindStyles.down.text)
                : "text-muted-foreground",
            )}
          >
            {summary.last24hErrorCount}
          </span>
        )),
    },
    {
      id: "warnings24h",
      header: "Warnings (24h)",
      sortValue: (s) => summaryById.get(s.id)?.last24hWarnCount ?? 0,
      cell: (s) =>
        metricCell(s.id, (summary) => (
          <span
            className={cn(
              "text-sm tabular-nums",
              summary.last24hWarnCount > 0
                ? cn("font-medium", statusKindStyles.degraded.text)
                : "text-muted-foreground",
            )}
          >
            {summary.last24hWarnCount}
          </span>
        )),
    },
    {
      id: "patterns",
      header: "Patterns",
      priority: "low",
      sortValue: (s) => summaryById.get(s.id)?.patternCount ?? 0,
      cell: (s) =>
        metricCell(s.id, (summary) => (
          <span className="text-sm tabular-nums text-muted-foreground">
            {summary.patternCount}
          </span>
        )),
    },
  ];

  // Environment sits right after the name; its filter defaults to ALL (not the
  // top-bar environment) because managers must see every stream here.
  const columns = baseColumns.toSpliced(1, 0, environmentColumn);

  return (
    <SettingsPageLayout
      width="table"
      title="Telemetry"
      createAction={createButton}
    >
      <QueryBoundary
        query={streamsRead}
        resource="streams"
        loading={<div className="space-y-2" aria-busy="true">
          <Skeleton variant="row" />
          <Skeleton variant="row" />
          <Skeleton variant="row" />
        </div>}
        empty={({ scope }) => <EmptyState
          icon={<ScrollText className="h-8 w-8" />}
          title={
            scope === "visible"
              ? "No log streams you can see"
              : "Turn your logs into health"
          }
          description="Stream logs into Checkstack over OTLP, native JSON or syslog. We group them into patterns, keep windowed aggregates, and let you assert on log-derived metrics, like 'more than 5 errors in 5 minutes' or 'no logs for 10 minutes', right alongside your other health checks."
          steps={[
            "Create a stream to get an ingest endpoint.",
            "Create a source and point your logging tool at it.",
            "Add a Log Stream health check and assert on the metrics.",
          ]}
          ownsCreateAction
          actions={createButton}
        />}
        isEmpty={() => streams.length === 0}
      >
        {() => (<DataTable
          noun={{ singular: "log stream", plural: "log streams" }}
          data={streams}
          columns={columns}
          getRowId={(s) => s.id}
          searchable
          searchPlaceholder="Search streams..."
          defaultSort={{ columnId: "name", direction: "asc" }}
          onRowClick={(s) =>
            navigate(
              resolveRoute(logstreamRoutes.routes.detail, { streamId: s.id }),
            )
          }
        />)}
      </QueryBoundary>

      <CreateStreamDialog open={createOpen} onOpenChange={setCreateOpen} />
    </SettingsPageLayout>
  );
}
