import { AuthApi } from "@checkstack/auth-common";
import { traceErrorSpikeEvidence } from "./problem-evidence";
import { defineStoryLinkResolver } from "@checkstack/problems-common";
import { TRACESTREAM_STORY_NAMESPACE } from "@checkstack/tracestream-common";
import { resolveTraceStreamLinks } from "./story-links";
import { defineTourChapters } from "@checkstack/tips-common";
import {
  createFrontendPlugin,
  defineFieldRenderer,
  extensionScope,
  FieldRendererSlot,
  IaLandingStatSlot,
  OptionsResolverSlot,
} from "@checkstack/frontend-api";
import { SamplingPolicyField } from "./components/SamplingPolicyField";
import { LogEventDetailSlot } from "@checkstack/logstream-common";
import { RunDetailExtrasSlot } from "@checkstack/healthcheck-common";
import { catalogContract } from "@checkstack/catalog-common";
import { tracestreamSystemHubExtensions } from "./system-hub";
import {
  tracestreamRoutes,
  tracestreamContract,
  pluginMetadata,
  tracestreamAccess,
  tracestreamSettingsSection,
  traceSamplingPolicyKind,
} from "@checkstack/tracestream-common";
import { tracestreamOptionsResolverExtensions } from "./health-options-resolvers";
import { CreateStreamSlot, SignalsExplorerTabSlot } from "@checkstack/telemetry-common";
import { useTracesTabCount } from "./lib/use-signals-tab-count";
import { TRACES_SIGNALS_FILTERS } from "./lib/signals-tab.logic";
import { ViewTraceForLogEvent } from "./components/ViewTraceForLogEvent";
import { ViewTraceForRun } from "./components/ViewTraceForRun";
import { tracesDashboardDataSource } from "./dashboards/traces-data-source";
import { tracestreamTourContribution } from "@checkstack/tracestream-common";

const ext = extensionScope({ plugin: pluginMetadata });


/**
 * Trace stream frontend plugin. Wires the list + detail routes under the
 * "Reliability" nav group with read gating and `manageCapability` on the
 * team-scopable `stream` type (so a team read-grant reveals the surface), and
 * registers the stream-scoped signals so the auto-invalidator narrows
 * invalidation to the ingesting stream (via each signal's `resourceKey`). The
 * list page opts its resource-agnostic summaries back into whole-plugin refresh
 * with `signalScope: "plugin"`.
 *
 * NOTE: the Settings tab now embeds the telemetry `StreamSourcesSection`
 * (signal "traces"), so telemetry sources can bind a trace stream. The
 * healthcheck strategy picker is wired below via the
 * `OptionsResolverSlot` (`@checkstack/frontend-api`) contributions (stream / service / operation
 * dropdown resolvers for the `tracestream` strategy's config + collector forms).
 */
export default createFrontendPlugin({
  metadata: pluginMetadata,
  // Cross-plugin "View trace" jumps: tracestream fills the log-event detail and
  // health-check run-detail slots. Each filler gates on a present trace id
  // before querying and self-hides when the id resolves to no readable trace.
  extensions: [
    defineTourChapters({ scope: ext, contribution: tracestreamTourContribution }),
    traceErrorSpikeEvidence,
    defineStoryLinkResolver({ scope: ext, namespace: TRACESTREAM_STORY_NAMESPACE, resolve: resolveTraceStreamLinks }),
    // The tail-sampling policy of the stream settings form.
    ext.slot(FieldRendererSlot, {
      id: "field-renderer.sampling-policy",
      ...defineFieldRenderer({ kind: traceSamplingPolicyKind, component: SamplingPolicyField }),
    }),
    // The Traces tab of Explore > Signals (multi-stream reads).
    // "N trace streams" on the Explore > Signals landing card.
    ext.slot(IaLandingStatSlot, {
      id: "signals-landing-stat",
      metadata: { routeIds: ["telemetry.signals"] },
      reads: [tracestreamContract.listStreams],
      load: () =>
        import("./components/signals/TraceStreamsLandingStat").then((m) => ({
          default: m.TraceStreamsLandingStat,
        })),
    }),
    // "New trace stream", opened by the source editor and the empty pages.
    ext.slot(CreateStreamSlot, {
      id: "create-stream",
      metadata: { signal: "traces", gate: { procedure: tracestreamContract.createStream } },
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
        kind: "traces",
        label: "Traces",
        order: 20,
        supportedFilters: TRACES_SIGNALS_FILTERS,
        useTabCount: useTracesTabCount,
        gate: { procedure: tracestreamContract.searchTracesAcrossStreams },
      },
      reads: [tracestreamContract.searchTracesAcrossStreams],
      // Filter options, the tab count and the opened trace's waterfall.
      optionalReads: [
        tracestreamContract.countTracesAcrossStreams,
        tracestreamContract.listServicesAcrossStreams,
        tracestreamContract.listStreams,
        tracestreamContract.getTrace,
        catalogContract.listSystems,
      ],
      load: () =>
        import("./components/signals/TracesSignalsTab").then((m) => ({
          default: m.TracesSignalsTab,
        })),
    }),
    ext.slot(LogEventDetailSlot, {
      id: "log-event-view-trace",
      reads: [
        tracestreamContract.listStreamsForPicker,
        tracestreamContract.findTraceById,
      ],
      component: ViewTraceForLogEvent,
    }),
    ext.slot(RunDetailExtrasSlot, {
      id: "run-view-trace",
      reads: [
        tracestreamContract.listStreamsForPicker,
        tracestreamContract.findTraceById,
      ],
      component: ViewTraceForRun,
    }),
    // Contribute the stream / service / operation dropdown resolvers for the
    // `tracestream` health-check strategy's config + collector fields. The
    // editor reads the metadata; the component is never rendered (metadata-only
    // contribution).
    // Options lists of this plugin's health-check collector fields.
    ...tracestreamOptionsResolverExtensions().map((metadata) =>
      ext.metadata(OptionsResolverSlot, {
        // `<plugin>.<list>` -> `options.<list>` (the scope adds the plugin id).
        id: `options.${metadata.resolver.slice(metadata.resolver.indexOf(".") + 1)}`,
        metadata,
      }),
    ),
    // Catalog system detail: a compact "Traces" card of the streams linked to
    // the system (self-hides when none). Lazy so it stays out of the initial
    // bundle and loads when a system-detail page renders.
    // System hub: traces section of the Signals tab.
    ...tracestreamSystemHubExtensions,
    // System dashboards data source (`tracestream.traces`): throughput, errors,
    // error rate, latency and trace lists. The query editor is lazy.
    tracesDashboardDataSource,
  ],
  // Settings > Organization > Telemetry > streams: the section is served on its
  // own page (`tracestreamRoutes.routes.home`), gated by the section's gate. The list
  // opens for `manage` (or a team owner/editor/creator grant); create, tokens
  // and settings stay gated per-action inside. Read-only callers use the
  // stream detail pages and the Signals explorer.
  settings: {
    sections: [
      {
        contribution: tracestreamSettingsSection,
        load: () =>
        import("./pages/TraceStreamListPage").then((m) => ({
          default: m.TraceStreamListPage,
        })),
      },
    ],
  },
  routes: [
    {
      route: tracestreamRoutes.routes.detail,
      // Its charts and lists follow the time range of the top bar.
      scope: { time: true },
      load: () =>
        import("./pages/TraceStreamDetailPage").then((m) => ({
          default: m.TraceStreamDetailPage,
        })),
      // Read, or a team grant on streams (what the detail page needs).
      gate: {
        any: [
          { anyRule: [tracestreamAccess.read] },
          { procedure: tracestreamContract.createStream },
        ],
      },
    },
  ],
});

export * from "./api";
