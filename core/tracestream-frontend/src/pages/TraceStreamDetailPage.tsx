import { resolveRoute } from "@checkstack/common";
import { telemetryRoutes } from "@checkstack/telemetry-common";
import { isObjectMissing, useBreadcrumbLabel, usePluginClient } from "@checkstack/frontend-api";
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
  TracestreamApi,
  tracestreamRoutes,
} from "@checkstack/tracestream-common";
import { OverviewTab } from "../components/tabs/OverviewTab";
import { TracesTab } from "../components/tabs/TracesTab";
import { ServicesTab } from "../components/tabs/ServicesTab";
import { SourcesTab } from "../components/tabs/SourcesTab";
import { SettingsTab } from "../components/tabs/SettingsTab";

const TAB_IDS = [
  "overview",
  "traces",
  "services",
  "sources",
  "settings",
] as const;
type TabId = (typeof TAB_IDS)[number];

const TAB_ITEMS = [
  { id: "overview", label: "Overview" },
  { id: "traces", label: "Traces" },
  { id: "services", label: "Services" },
  { id: "sources", label: "Sources" },
  { id: "settings", label: "Settings" },
];

/**
 * Trace-stream detail with Overview / Traces / Services / Sources / Settings
 * tabs. The active tab, the opened trace id and a service deep-link all live in
 * the URL, so a link opens the right tab (and trace) directly.
 */
export function TraceStreamDetailPage() {
  const { streamId } = useParams<{ streamId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const client = usePluginClient(TracestreamApi);

  // gcTime:0 so the Settings form's one-shot seeding never races a warm cache
  // (see the query-invalidation rule for init-once editor loaders).
  const streamQuery = client.getStream.useGatedQuery(
    { id: streamId ?? "" },
    { enabled: !!streamId, gcTime: 0, keepOnError: true },
  );
  const stream =
    streamQuery.state === "ready" ? streamQuery.data : undefined;

  useBreadcrumbLabel({
    routeId: tracestreamRoutes.routes.detail.id,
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
    // Leaving the Traces tab drops the opened-trace deep link.
    if (tabId !== "traces") next.delete("trace");
    setSearchParams(next, { replace: true });
  };

  const openTrace = (traceId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set("tab", "traces");
    next.set("trace", traceId);
    setSearchParams(next);
  };

  const setOpenTraceParam = (traceId: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (traceId) next.set("trace", traceId);
    else next.delete("trace");
    // A history entry per open/close, so browser Back closes the trace.
    setSearchParams(next);
  };

  const openTraceId = searchParams.get("trace");
  const initialService = searchParams.get("service");

  if (streamQuery.state === "idle" || isObjectMissing(streamQuery)) {
    return (
      <NotFound
        subject="trace stream"
        backTo={{ label: "logs, metrics and traces", to: resolveRoute(telemetryRoutes.routes.signals) }}
      />
    );
  }

  return (
    <PageLayout
      title={stream?.name ?? "Trace stream"}
      subtitle={stream?.description ?? undefined}
      loading={streamQuery.state === "loading"}
      loadingKind="detail"
      // A caller who may not read this stream gets the access-denied page.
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
              <OverviewTab streamId={record.id} onOpenTrace={openTrace} />
            </TabPanel>

            <TabPanel id="traces" activeTab={activeTab}>
              <TracesTab
                key={record.id}
                streamId={record.id}
                openTraceId={openTraceId}
                initialServiceName={initialService}
                onOpenTraceChange={setOpenTraceParam}
              />
            </TabPanel>

            <TabPanel id="services" activeTab={activeTab}>
              <ServicesTab streamId={record.id} />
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
