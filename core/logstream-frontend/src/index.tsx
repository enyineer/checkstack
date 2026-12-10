import {
  createFrontendPlugin,
  extensionScope,
  IaLandingStatSlot,
} from "@checkstack/frontend-api";
import { HealthCheckConfigOptionsResolverSlot } from "@checkstack/healthcheck-frontend";
import { TraceCorrelationsSlot } from "@checkstack/tracestream-common";
import { logstreamSystemHubExtensions } from "./system-hub";
import {
  logstreamRoutes,
  logstreamContract,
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
import { logstreamTourContribution } from "@checkstack/logstream-common";

const ext = extensionScope(pluginMetadata);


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
  tour: { contribution: logstreamTourContribution },
  extensions: [
    // The Logs tab of Explore > Signals (multi-stream reads).
    // "N log streams" on the Explore > Signals landing card.
    ext.slot(IaLandingStatSlot, {
      id: "signals-landing-stat",
      metadata: { routeIds: ["telemetry.signals"] },
      load: () =>
        import("./components/signals/LogStreamsLandingStat").then((m) => ({
          default: m.LogStreamsLandingStat,
        })),
    }),
    ext.slot(SignalsExplorerTabSlot, {
      id: "signals-tab",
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
    ext.metadata(HealthCheckConfigOptionsResolverSlot, {
      id: "health-config-options-resolvers",
      metadata: {
        strategyId: LOGSTREAM_STRATEGY_ID,
        buildResolvers: buildLogstreamOptionsResolvers,
      },
    }),
    // Contribute the "correlated logs" panel to the trace detail view: the log
    // lines sharing the open trace's id, grouped per stream. Self-hides when the
    // trace has no correlated logs.
    ext.slot(TraceCorrelationsSlot, {
      id: "trace-correlations",
      component: ({ traceId, startTs, endTs }) => (
        <CorrelatedLogs traceId={traceId} startTs={startTs} endTs={endTs} />
      ),
    }),
    // Compact "Logs" card on the catalog system detail page: the streams linked
    // to the system. Lazy - only loads when a system-detail page renders.
    // System hub: logs section of the Signals tab.
    ...logstreamSystemHubExtensions,
    // System dashboards data source (`logstream.logs`): log lines, severity
    // volume and top-pattern volume. The query editor is lazy.
    logsDashboardDataSource,
  ],
  // Settings > Organization > Telemetry > streams: the section is served on its
  // own page (`logstreamRoutes.routes.home`), gated by the section's gate. The list
  // opens for `manage` (or a team owner/editor/creator grant); create, tokens
  // and settings stay gated per-action inside. Read-only callers use the
  // stream detail pages and the Signals explorer.
  settings: {
    sections: [
      {
        contribution: logstreamSettingsSection,
        load: () =>
        import("./pages/LogStreamListPage").then((m) => ({
          default: m.LogStreamListPage,
        })),
      },
    ],
  },
  routes: [
    {
      route: logstreamRoutes.routes.detail,
      load: () =>
        import("./pages/LogStreamDetailPage").then((m) => ({
          default: m.LogStreamDetailPage,
        })),
      // Read, or a team grant on streams (what the detail page needs).
      gate: {
        any: [
          { anyRule: [logstreamAccess.read] },
          { procedure: logstreamContract.createStream },
        ],
      },
    },
  ],
});

export * from "./api";
