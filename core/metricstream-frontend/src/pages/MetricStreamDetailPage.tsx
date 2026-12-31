import { resolveRoute } from "@checkstack/common";
import { telemetryRoutes } from "@checkstack/telemetry-common";
import {
  isObjectMissing,
  readyData,
  useBreadcrumbLabel,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  NotFound,
  PageLayout,
  Tabs,
  TabPanel,
  Skeleton,
  QueryBoundary,
} from "@checkstack/ui";
import { useParams, useSearchParams } from "react-router";
import {
  MetricstreamApi,
  metricstreamRoutes,
} from "@checkstack/metricstream-common";
import { OverviewTab } from "../components/tabs/OverviewTab";
import { MetricsTab } from "../components/tabs/MetricsTab";
import { SourcesTab } from "../components/tabs/SourcesTab";
import { SettingsTab } from "../components/tabs/SettingsTab";

const TAB_IDS = ["overview", "metrics", "sources", "settings"] as const;
type TabId = (typeof TAB_IDS)[number];

const TAB_ITEMS = [
  { id: "overview", label: "Overview" },
  { id: "metrics", label: "Metrics" },
  { id: "sources", label: "Sources" },
  { id: "settings", label: "Settings" },
];

/**
 * Metric-stream detail with Overview / Metrics / Sources / Settings tabs. The
 * active tab lives in the URL, so a link opens the right tab directly.
 */
export function MetricStreamDetailPage() {
  const { streamId } = useParams<{ streamId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const client = usePluginClient(MetricstreamApi);

  // gcTime:0 so the Settings form's one-shot seeding never races a warm cache
  // (see the query-invalidation rule for init-once editor loaders).
  const streamQuery = client.getStream.useGatedQuery(
    { id: streamId ?? "" },
    { enabled: !!streamId, gcTime: 0, keepOnError: true },
  );
  // Title / breadcrumb label only; the body renders through QueryBoundary.
  const stream = readyData(streamQuery);
  const isLoading = streamQuery.state === "loading";

  useBreadcrumbLabel({
    routeId: metricstreamRoutes.routes.detail.id,
    label: stream?.name,
  });

  const requestedTab = searchParams.get("tab");
  const activeTab: TabId = (TAB_IDS as readonly string[]).includes(
    requestedTab ?? "",
  )
    ? (requestedTab as TabId)
    : "overview";

  const selectTab = (tabId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set("tab", tabId);
    setSearchParams(next, { replace: true });
  };

  if (streamQuery.state === "idle" || isObjectMissing(streamQuery)) {
    return (
      <NotFound
        subject="metric stream"
        backTo={{ label: "logs, metrics and traces", to: resolveRoute(telemetryRoutes.routes.signals) }}
      />
    );
  }

  return (
    <PageLayout
      title={stream?.name ?? "Metric stream"}
      subtitle={stream?.description ?? undefined}
      loading={isLoading}
      loadingKind="detail"
    >
      <div className="space-y-4">
        <QueryBoundary
          query={streamQuery}
          resource="stream"
          loading={
            <div className="space-y-3" aria-busy="true">
              <Skeleton variant="card" />
              <Skeleton variant="chart" />
            </div>
          }
        >
          {(record) => (
          <>
            <Tabs
              items={TAB_ITEMS}
              value={activeTab}
              onValueChange={selectTab}
            />

            <TabPanel id="overview" activeTab={activeTab}>
              <OverviewTab streamId={record.id} />
            </TabPanel>

            <TabPanel id="metrics" activeTab={activeTab}>
              <MetricsTab streamId={record.id} />
            </TabPanel>

            <TabPanel id="sources" activeTab={activeTab}>
              <SourcesTab stream={record} />
            </TabPanel>

            <TabPanel id="settings" activeTab={activeTab}>
              <SettingsTab stream={record} />
            </TabPanel>
          </>
          )}
        </QueryBoundary>
      </div>
    </PageLayout>
  );
}
