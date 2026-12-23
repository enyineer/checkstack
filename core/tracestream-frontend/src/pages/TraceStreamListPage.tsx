import { countLabel, resolveRoute, loadErrorText } from "@checkstack/common";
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
  StatusBadge,
  formatNumber,
  formatRelativeTime,
  type DataTableColumn,
  QueryBoundary,
  NoValue,
} from "@checkstack/ui";
import { Waypoints, Plus } from "lucide-react";
import {
  TracestreamApi,
  type TraceStream,
  type TraceStreamSummary,
  tracestreamRoutes,
} from "@checkstack/tracestream-common";
import { useNavigate } from "react-router";
import { useStreamEnvironmentColumn } from "@checkstack/telemetry-frontend";
import { CatalogApi } from "@checkstack/catalog-common";
import { CreateStreamDialog } from "../components/CreateStreamDialog";

/** Stable accessor for the Environment column (a fresh closure would re-memo it). */
const getStreamEnvironmentId = (stream: TraceStream) => stream.environmentId;

/**
 * Trace streams list. A read surface: the create action is gated on the
 * contract-derived `createStream` verdict, and the empty state coaches a new
 * user through shipping their first spans. Per-row activity comes from ONE
 * batched, RLAC-filtered `listStreamSummaries` query (never a per-row fetch).
 */
export function TraceStreamListPage() {
  const client = usePluginClient(TracestreamApi);
  const accessApi = useApi(accessApiRef);
  const navigate = useNavigate();
  const [createOpen, setCreateOpen] = useState(false);

  // Both queries are resource-agnostic (they span all streams), so they opt
  // into whole-plugin refresh on ANY stream's activity signal via
  // `signalScope: "plugin"`. Detail-page queries need no opt-in -
  // their input carries the streamId, so they auto-match only their own stream.
  const streamsRead = client.listStreams.useGatedQuery(
    {},
    { signalScope: "plugin" },
  );
  const summaries = client.listStreamSummaries.useGatedQuery(
    {},
    { signalScope: "plugin" },
  );
  const { allowed: canCreate } = accessApi.useProcedureAccess(
    TracestreamApi.contract.createStream,
  );

  const streams = readyData(streamsRead)?.streams ?? [];
  // Environment names only (a label lookup): no ready list = no names.
  const catalogClient = usePluginClient(CatalogApi);
  const environments = readyData(catalogClient.listEnvironments.useGatedQuery({}));
  const environmentColumn = useStreamEnvironmentColumn<TraceStream>({
    streams,
    getEnvironmentId: getStreamEnvironmentId,
    environments,
  });
  const summaryById = new Map<string, TraceStreamSummary>(
    (readyData(summaries)?.summaries ?? []).map((s) => [s.id, s]),
  );

  const metricCell = (
    streamId: string,
    render: (summary: TraceStreamSummary) => ReactNode,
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

  const baseColumns: DataTableColumn<TraceStream>[] = [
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
      id: "traces",
      header: "Traces (24h)",
      priority: "low",
      sortValue: (s) => summaryById.get(s.id)?.traces24h ?? 0,
      cell: (s) =>
        metricCell(s.id, (summary) => (
          <span className="text-sm tabular-nums text-muted-foreground">
            {formatNumber(summary.traces24h)}
          </span>
        )),
    },
    {
      id: "errors",
      header: "Error traces (24h)",
      priority: "low",
      sortValue: (s) => summaryById.get(s.id)?.errorTraces24h ?? 0,
      cell: (s) =>
        metricCell(s.id, (summary) =>
          summary.errorTraces24h > 0 ? (
            <StatusBadge
              status="down"
              label={countLabel({ count: summary.errorTraces24h, singular: "error" })}
            />
          ) : (
            <NoValue className="text-sm" />
          ),
        ),
    },
    {
      id: "services",
      header: "Services",
      sortValue: (s) => summaryById.get(s.id)?.serviceCount ?? 0,
      cell: (s) =>
        metricCell(s.id, (summary) => (
          <span className="text-sm tabular-nums text-muted-foreground">
            {formatNumber(summary.serviceCount)}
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
          icon={<Waypoints className="h-8 w-8" />}
          title={
            scope === "visible"
              ? "No trace streams you can see"
              : "See how requests flow through your system"
          }
          description="Stream distributed traces into Checkstack over OTLP. We tail-sample the interesting traces (errors, slow, and a baseline), keep windowed per-operation aggregates, and let you search traces and inspect their waterfalls."
          steps={[
            "Create a stream to get an ingest endpoint.",
            "Create a source and point your tracing tool at it.",
            "Point your OpenTelemetry exporter at the stream.",
            "Search traces and open a waterfall to inspect spans.",
          ]}
          ownsCreateAction
          actions={createButton}
        />}
        isEmpty={() => streams.length === 0}
      >
        {() => (<DataTable
          noun={{ singular: "trace stream", plural: "trace streams" }}
          data={streams}
          columns={columns}
          getRowId={(s) => s.id}
          searchable
          searchPlaceholder="Search streams..."
          defaultSort={{ columnId: "name", direction: "asc" }}
          onRowClick={(s) =>
            navigate(
              resolveRoute(tracestreamRoutes.routes.detail, { streamId: s.id }),
            )
          }
        />)}
      </QueryBoundary>

      <CreateStreamDialog open={createOpen} onOpenChange={setCreateOpen} />
    </SettingsPageLayout>
  );
}
