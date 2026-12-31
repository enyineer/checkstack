import { AuthApi } from "@checkstack/auth-common";
import { logErrorSpikeEvidence } from "./problem-evidence";
import { defineStoryLinkResolver } from "@checkstack/problems-common";
import { LOGSTREAM_STORY_NAMESPACE } from "@checkstack/logstream-common";
import { resolveLogStreamLinks } from "./story-links";
import { defineTourChapters } from "@checkstack/tips-common";
import {
  createFrontendPlugin,
  extensionScope,
  IaLandingStatSlot,
  OptionsResolverSlot,
} from "@checkstack/frontend-api";
import {
  TraceCorrelationsSlot,
  tracestreamContract,
} from "@checkstack/tracestream-common";
import { catalogContract } from "@checkstack/catalog-common";
import { logstreamSystemHubExtensions } from "./system-hub";
import {
  logstreamRoutes,
  logstreamContract,
  pluginMetadata,
  logstreamAccess,
  logstreamSettingsSection,
} from "@checkstack/logstream-common";
import { CreateStreamSlot, SignalsExplorerTabSlot } from "@checkstack/telemetry-common";
import { useLogsTabCount } from "./lib/use-signals-tab-count";
import { logstreamOptionsResolverExtensions } from "./health-options-resolvers";
import { LOGS_SIGNALS_FILTERS } from "./lib/signals-tab.logic";
import { CorrelatedLogs } from "./components/CorrelatedLogs";
import { logsDashboardDataSource } from "./dashboards/logs-data-source";
import { logstreamTourContribution } from "@checkstack/logstream-common";

const ext = extensionScope({ plugin: pluginMetadata });


/**
 * Log stream frontend plugin. Phase-1 skeleton: the two routes and the
 * "Reliability" nav entry are wired with the correct access gating and
 * `manageCapability`, so team-scoped stream managers see the surface. The
 * Frontend agent fills the page bodies (plan §9).
 */
export default createFrontendPlugin({
  metadata: pluginMetadata,
  // Contribute the stream / pattern dropdown resolvers for the `logstream`
  // health-check strategy's config fields. The editor reads the metadata; the
  // component is never rendered (metadata-only contribution).
  extensions: [
    defineTourChapters({ scope: ext, contribution: logstreamTourContribution }),
    logErrorSpikeEvidence,
    defineStoryLinkResolver({ scope: ext, namespace: LOGSTREAM_STORY_NAMESPACE, resolve: resolveLogStreamLinks }),
    // The Logs tab of Explore > Signals (multi-stream reads).
    // "N log streams" on the Explore > Signals landing card.
    ext.slot(IaLandingStatSlot, {
      id: "signals-landing-stat",
      metadata: { routeIds: ["telemetry.signals"] },
      reads: [logstreamContract.listStreams],
      load: () =>
        import("./components/signals/LogStreamsLandingStat").then((m) => ({
          default: m.LogStreamsLandingStat,
        })),
    }),
    // "New log stream", opened by the source editor and the empty pages.
    ext.slot(CreateStreamSlot, {
      id: "create-stream",
      metadata: { signal: "logs", gate: { procedure: logstreamContract.createStream } },
      // The team picker of the dialog. It copes without them.
      optionalReads: [AuthApi.contract.getMyTeams, AuthApi.contract.getMyManagingTeams],
      load: () =>
        import("./components/CreateStreamDialog").then((m) => ({
          default: m.CreateStreamDialog,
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
        gate: { procedure: logstreamContract.searchEventsAcrossStreams },
      },
      reads: [logstreamContract.searchEventsAcrossStreams],
      // The volume chart, top patterns, filter options, the tab count and the
      // selected pattern's linked panel and alert dialog: each handles its own
      // denied / failed state.
      optionalReads: [
        logstreamContract.getSeverityBucketsAcrossStreams,
        logstreamContract.listPatternsAcrossStreams,
        logstreamContract.countLogsAcrossStreams,
        logstreamContract.listStreams,
        logstreamContract.listSystemLinks,
        logstreamContract.listPatternAlerts,
        logstreamContract.findEventsByTraceId,
        tracestreamContract.findTraceById,
        catalogContract.listSystems,
      ],
      load: () =>
        import("./components/signals/LogsSignalsTab").then((m) => ({
          default: m.LogsSignalsTab,
        })),
    }),
    // Options lists of this plugin's health-check collector fields.
    ...logstreamOptionsResolverExtensions().map((metadata) =>
      ext.metadata(OptionsResolverSlot, {
        // `<plugin>.<list>` -> `options.<list>` (the scope adds the plugin id).
        id: `options.${metadata.resolver.slice(metadata.resolver.indexOf(".") + 1)}`,
        metadata,
      }),
    ),
    // Contribute the "correlated logs" panel to the trace detail view: the log
    // lines sharing the open trace's id, grouped per stream. Self-hides when the
    // trace has no correlated logs.
    ext.slot(TraceCorrelationsSlot, {
      id: "trace-correlations",
      reads: [logstreamContract.findEventsByTraceId],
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
      // Its charts and lists follow the time range of the top bar.
      scope: { time: true },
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
