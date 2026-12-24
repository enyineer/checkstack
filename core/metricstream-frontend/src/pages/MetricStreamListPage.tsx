import { resolveRoute, loadErrorText } from "@checkstack/common";
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import {
  readyData,
  useApi,
  usePluginClient,
  accessApiRef,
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
  statusKindStyles,
  cn,
  type ListColumns,
  type ListFactColumn,
  QueryBoundary,
  NoValue,
} from "@checkstack/ui";
import { Gauge, Plus } from "lucide-react";
import {
  MetricstreamApi,
  type MetricStream,
  type MetricStreamSummary,
  metricstreamRoutes,
} from "@checkstack/metricstream-common";
import { useStreamEnvironmentColumn } from "@checkstack/telemetry-frontend";
import { CatalogApi } from "@checkstack/catalog-common";
import { CreateStreamDialog } from "../components/CreateStreamDialog";
import { seriesUsageRatio, seriesUsageTone } from "../lib/usage-tone";

/** Stable accessor for the Environment column (a fresh closure would re-memo it). */
const getStreamEnvironmentId = (stream: MetricStream) => stream.environmentId;

/**
 * Metric streams list. A read surface: the create action is gated on the
 * contract-derived `createStream` verdict, and the empty state coaches a new
 * user through shipping their first metrics.
 */
export function MetricStreamListPage() {
  const navigate = useNavigate();
  const client = usePluginClient(MetricstreamApi);
  const accessApi = useApi(accessApiRef);
  const [createOpen, setCreateOpen] = useState(false);

  // These two are resource-agnostic (they span all streams and show per-row
  // activity), so they opt into whole-plugin refresh on ANY stream's activity
  // signal via `signalScope: "plugin"`. Detail-page queries need no opt-in -
  // their input carries the streamId, so they auto-match only their own stream.
  const streamsRead = client.listStreams.useGatedQuery({});
  // Per-stream activity metrics in ONE batched, RLAC-filtered query (never a
  // per-row fetch); joined to the stream rows client-side by `id`.
  const summariesRead = client.listStreamSummaries.useGatedQuery({});
  const summaryData = readyData(summariesRead);
  const summariesLoading = summariesRead.state === "loading";
  // A failed (or denied) summaries read shows "-" in the activity cells, never
  // a zero that would read as "no traffic".
  const summariesUnavailable =
    summariesRead.state === "error" || summariesRead.state === "denied";
  const { allowed: canCreate } = accessApi.useProcedureAccess(
    MetricstreamApi.contract.createStream,
  );

  // The table's rows; empty/error/denied states render through QueryBoundary.
  const streams = readyData(streamsRead)?.streams ?? [];
  // Environment names only (a label lookup): no ready list = no names.
  const catalogClient = usePluginClient(CatalogApi);
  const environments = readyData(catalogClient.listEnvironments.useGatedQuery({}));
  const environmentColumn = useStreamEnvironmentColumn<MetricStream>({
    streams,
    getEnvironmentId: getStreamEnvironmentId,
    environments,
  });
  const summaryById = new Map<string, MetricStreamSummary>(
    (summaryData?.summaries ?? []).map((s) => [s.id, s]),
  );

  // Render a metric cell: skeleton while summaries load, else the value.
  const metricCell = (
    streamId: string,
    render: (summary: MetricStreamSummary) => ReactNode,
  ): ReactNode => {
    const summary = summaryById.get(streamId);
    if (summary) return render(summary);
    if (summariesLoading)
      return <Skeleton variant="text" className="h-4 w-10" />;
    if (summariesUnavailable) {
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

  const baseFacts: ListFactColumn<MetricStream>[] = [
    {
      id: "lastReceived",
      header: "Last received",
      priority: "medium",
      card: true,
      width: "8rem",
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
      id: "rate",
      header: "Datapoints / min",
      priority: "low",
      card: false,
      width: "9rem",
      numeric: true,
      sortValue: (s) => summaryById.get(s.id)?.approxDatapointsPerMinute ?? 0,
      cell: (s) =>
        metricCell(s.id, (summary) => (
          <span className="text-sm tabular-nums text-muted-foreground">
            {formatNumber(summary.approxDatapointsPerMinute)}
          </span>
        )),
    },
    {
      id: "series",
      header: "Series used",
      priority: "high",
      card: true,
      width: "10rem",
      numeric: true,
      sortValue: (s) => {
        const summary = summaryById.get(s.id);
        return summary
          ? seriesUsageRatio({
              seriesCount: summary.seriesCount,
              seriesCap: summary.seriesCap,
            })
          : 0;
      },
      cell: (s) =>
        metricCell(s.id, (summary) => {
          const ratio = seriesUsageRatio({
            seriesCount: summary.seriesCount,
            seriesCap: summary.seriesCap,
          });
          const tone = seriesUsageTone(ratio);
          return (
            <span
              className={cn(
                "text-sm tabular-nums",
                tone === "danger"
                  ? cn("font-medium", statusKindStyles.down.text)
                  : tone === "warning"
                    ? cn("font-medium", statusKindStyles.degraded.text)
                    : "text-muted-foreground",
              )}
            >
              {formatNumber(summary.seriesCount)} /{" "}
              {formatNumber(summary.seriesCap)}
            </span>
          );
        }),
    },
    {
      id: "dropped",
      header: "Not stored",
      priority: "low",
      card: false,
      width: "8rem",
      sortValue: (s) => summaryById.get(s.id)?.droppedSeriesCount ?? 0,
      cell: (s) =>
        metricCell(s.id, (summary) =>
          summary.droppedSeriesCount > 0 ? (
            <StatusBadge
              status="degraded"
              label={`${formatNumber(summary.droppedSeriesCount)} not stored`}
            />
          ) : (
            <span className="text-sm text-muted-foreground">0</span>
          ),
        ),
    },
  ];

  // Environment comes first among the facts; its filter defaults to ALL (not the
  // top-bar environment) because managers must see every stream here.
  const columns: ListColumns<MetricStream> = {
    name: {
      text: (s) => s.name,
      description: (s) => s.description,
      to: (s) =>
        resolveRoute(metricstreamRoutes.routes.detail, { streamId: s.id }),
    },
    facts: [environmentColumn, ...baseFacts],
  };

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
        empty={({ scope }) => scope === "visible" ? (
          <EmptyState
            icon={<Gauge className="h-8 w-8" />}
            title="No metric streams you can see"
            description="Streams shared with your teams appear here."
            ownsCreateAction
            actions={createButton}
          />
        ) : (<EmptyState
          icon={<Gauge className="h-8 w-8" />}
          title="Turn your metrics into health"
          description="Stream metrics into Checkstack over OTLP, native JSON or Prometheus scraping. We keep windowed aggregates per series and let you assert on them, like 'error rate over 1% for 5 minutes' or 'queue depth above 1000', right alongside your other health checks."
          steps={[
            "Create a stream to get an ingest endpoint.",
            "Create a source, then point your monitoring tool at it or let Checkstack read it.",
            "Add a Metric Stream health check and assert on the metrics.",
          ]}
          ownsCreateAction
          actions={createButton}
        />)}
        isEmpty={(page) => page.streams.length === 0}
      >
        {(page) => (<DataTable
          noun={{ singular: "metric stream", plural: "metric streams" }}
          data={page.streams}
          columns={columns}
          getRowId={(s) => s.id}
          onRowClick={(s) =>
            void navigate(resolveRoute(metricstreamRoutes.routes.detail, { streamId: s.id }))
          }
          searchable
          defaultSort={{ columnId: "name", direction: "asc" }}
        />)}
      </QueryBoundary>

      <CreateStreamDialog open={createOpen} onOpenChange={setCreateOpen} />
    </SettingsPageLayout>
  );
}
