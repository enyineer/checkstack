import {
  createFrontendPlugin,
  createSlotExtension,
  IaLandingStatSlot,
} from "@checkstack/frontend-api";
import { HealthCheckConfigOptionsResolverSlot } from "@checkstack/healthcheck-frontend";
import { TraceCorrelationsSlot } from "@checkstack/tracestream-common";
import {
  SystemSignalsSlot,
} from "@checkstack/catalog-common";
import { logstreamSystemHubExtensions } from "./system-hub";
import {
  logstreamRoutes,
  pluginMetadata,
  logstreamAccess,
  logstreamResourceTypes,
  LOGSTREAM_STRATEGY_ID,
  LOGSTREAM_ACTIVITY,
  LOGSTREAM_IMPORTANT_EVENT,
  logstreamSettingsSection,
} from "@checkstack/logstream-common";
import { SignalsExplorerTabSlot } from "@checkstack/telemetry-common";
import { useLogsTabCount } from "./lib/use-signals-tab-count";
import { buildLogstreamOptionsResolvers } from "./health-options-resolvers";
import { LOGS_SIGNALS_FILTERS } from "./lib/signals-tab.logic";
import { CorrelatedLogs } from "./components/CorrelatedLogs";
import { logsDashboardDataSource } from "./dashboards/logs-data-source";

/**
 * Log stream frontend plugin. Phase-1 skeleton: the two routes and the
 * "Reliability" nav entry are wired with the correct access gating and
 * `manageCapability`, so team-scoped stream managers see the surface. The
 * Frontend agent fills the page bodies (plan §9).
 */
export default createFrontendPlugin({
  metadata: pluginMetadata,
  // Register the stream-scoped signals so the auto-invalidator narrows
  // invalidation to the ingesting stream (via each signal's `resourceKey`)
  // instead of refetching every open logstream query on any stream's activity.
  // The list page opts its resource-agnostic summaries back into whole-plugin
  // refresh with `meta: { signalScope: "plugin" }`.
  signals: [LOGSTREAM_ACTIVITY, LOGSTREAM_IMPORTANT_EVENT],
  // Contribute the stream / pattern dropdown resolvers for the `logstream`
  // health-check strategy's config fields. The editor reads the metadata; the
  // component is never rendered (metadata-only contribution).
  extensions: [
    // The Logs tab of Explore > Signals (multi-stream reads).
    // "N log streams" on the Explore > Signals landing card.
    createSlotExtension(IaLandingStatSlot, {
      id: "logstream.signals-landing-stat",
      metadata: { routeIds: ["telemetry.signals"] },
      load: () =>
        import("./components/signals/LogStreamsLandingStat").then((m) => ({
          default: m.LogStreamsLandingStat,
        })),
    }),
    createSlotExtension(SignalsExplorerTabSlot, {
      id: "logstream.signals-tab",
      metadata: {
        kind: "logs",
        label: "Logs",
        order: 0,
        supportedFilters: LOGS_SIGNALS_FILTERS,
        useTabCount: useLogsTabCount,
        access: {
          accessRule: logstreamAccess.read,
          objectType: logstreamResourceTypes.stream,
        },
      },
      load: () =>
        import("./components/signals/LogsSignalsTab").then((m) => ({
          default: m.LogsSignalsTab,
        })),
    }),
    createSlotExtension(HealthCheckConfigOptionsResolverSlot, {
      id: "logstream.health-config-options-resolvers",
      component: () => null,
      metadata: {
        strategyId: LOGSTREAM_STRATEGY_ID,
        buildResolvers: buildLogstreamOptionsResolvers,
      },
    }),
    // Contribute the "correlated logs" panel to the trace detail view: the log
    // lines sharing the open trace's id, grouped per stream. Self-hides when the
    // trace has no correlated logs.
    createSlotExtension(TraceCorrelationsSlot, {
      id: "logstream.trace-correlations",
      component: ({ traceId, startTs, endTs }) => (
        <CorrelatedLogs traceId={traceId} startTs={startTs} endTs={endTs} />
      ),
    }),
    // Compact "Logs" card on the catalog system detail page: the streams linked
    // to the system. Lazy - only loads when a system-detail page renders.
    // System hub: logs section of the Signals tab.
    ...logstreamSystemHubExtensions,
    // Headless dashboard signals filler: linked streams' error spikes. Lazy -
    // only loads when the dashboard overview mounts the slot.
    createSlotExtension(SystemSignalsSlot, {
      id: "logstream.dashboard.signals",
      load: () =>
        import("./components/LogSignalsFiller").then((m) => ({
          default: m.LogSignalsFiller,
        })),
    }),
    // System dashboards data source (`logstream.logs`): log lines, severity
    // volume and top-pattern volume. The query editor is lazy.
    logsDashboardDataSource,
  ],
  // Settings > Organization > Telemetry > streams: the list route above is
  // the section's own page, so the contribution has no `load`.
  settings: { sections: [{ contribution: logstreamSettingsSection }] },
  routes: [
    {
      route: logstreamRoutes.routes.home,
      load: () =>
        import("./pages/LogStreamListPage").then((m) => ({
          default: m.LogStreamListPage,
        })),
      title: "Log Streams",
      // The list is a READ surface (create/tokens/settings are gated per-action
      // inside the pages via useGatedMutation). Streams are team-scopable, so a
      // team read grant (no global rule) must reveal the route: manageCapability
      // admits grant-holders of `logstream.stream` even though the gate is read.
      // The objectType MUST be the team-scopable type - the CI guard checks it.
      accessRule: logstreamAccess.read,
      manageCapability: {
        objectType: logstreamResourceTypes.stream,
      },
    },
    {
      route: logstreamRoutes.routes.detail,
      load: () =>
        import("./pages/LogStreamDetailPage").then((m) => ({
          default: m.LogStreamDetailPage,
        })),
      title: "Log Stream",
      accessRule: logstreamAccess.read,
      manageCapability: {
        objectType: logstreamResourceTypes.stream,
      },
    },
  ],
});

export * from "./api";
