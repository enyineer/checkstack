import { AuthApi } from "@checkstack/auth-common";
import { metricScrapeFailingEvidence } from "./problem-evidence";
import { defineStoryLinkResolver } from "@checkstack/problems-common";
import { METRICSTREAM_STORY_NAMESPACE } from "@checkstack/metricstream-common";
import { resolveMetricStreamLinks } from "./story-links";
import { defineTourChapters } from "@checkstack/tips-common";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  createFrontendPlugin,
  extensionScope,
  IaLandingStatSlot,
  OptionsResolverSlot,
} from "@checkstack/frontend-api";
import { metricstreamSystemHubExtensions } from "./system-hub";
import {
  metricstreamRoutes,
  metricstreamContract,
  pluginMetadata,
  metricstreamAccess,
  metricstreamSettingsSection,
} from "@checkstack/metricstream-common";
import { metricstreamOptionsResolverExtensions } from "./health-options-resolvers";
import { CreateStreamSlot, SignalsExplorerTabSlot } from "@checkstack/telemetry-common";
import { useMetricsTabCount } from "./lib/use-signals-tab-count";
import { METRICS_SIGNALS_FILTERS } from "./lib/signals-tab.logic";
import { metricDashboardDataSource } from "./dashboards/metric-data-source";
import { metricstreamTourContribution } from "@checkstack/metricstream-common";

const ext = extensionScope({ plugin: pluginMetadata });


/**
 * Metric stream frontend plugin. Phase B2 skeleton: the two routes and the
 * "Reliability" nav entry are wired with the correct access gating and
 * `manageCapability`, so team-scoped stream managers see the surface, and the
 * health-check config resolvers are contributed. The C3 agent fills the page
 * bodies.
 */
export default createFrontendPlugin({
  metadata: pluginMetadata,
  // Contribute the stream / metric-name / label dropdown resolvers for the
  // `metricstream` health-check strategy's config fields. The editor reads the
  // metadata; the component is never rendered (metadata-only contribution).
  extensions: [
    defineTourChapters({ scope: ext, contribution: metricstreamTourContribution }),
    metricScrapeFailingEvidence,
    defineStoryLinkResolver({ scope: ext, namespace: METRICSTREAM_STORY_NAMESPACE, resolve: resolveMetricStreamLinks }),
    // The Metrics tab of Explore > Signals (multi-stream reads).
    // "N metric streams" on the Explore > Signals landing card.
    ext.slot(IaLandingStatSlot, {
      id: "signals-landing-stat",
      metadata: { routeIds: ["telemetry.signals"] },
      reads: [metricstreamContract.listStreams],
      load: () =>
        import("./components/signals/MetricStreamsLandingStat").then((m) => ({
          default: m.MetricStreamsLandingStat,
        })),
    }),
    // "New metric stream", opened by the source editor and the empty pages.
    ext.slot(CreateStreamSlot, {
      id: "create-stream",
      metadata: { signal: "metrics", gate: { procedure: metricstreamContract.createStream } },
      // The team picker of the dialog. It copes without them.
      optionalReads: [AuthApi.contract.getMyTeams, AuthApi.contract.getMyManagingTeams],
      load: () =>
        import("./components/CreateStreamDialog").then((m) => ({
          default: m.CreateStreamDialog,
        })),
    }),
    ext.slot(SignalsExplorerTabSlot, {
      id: "signals-tab",
      reads: [metricstreamContract.listMetricNamesAcrossStreams],
      // Charts, the tab-count badge and the picker options: each degrades on
      // its own (a denied chart is left out, a missing list offers fewer
      // choices).
      optionalReads: [
        metricstreamContract.getMetricBuckets,
        metricstreamContract.countMetricsAcrossStreams,
        metricstreamContract.listStreams,
        CatalogApi.contract.listSystems,
      ],
      metadata: {
        kind: "metrics",
        label: "Metrics",
        order: 10,
        supportedFilters: METRICS_SIGNALS_FILTERS,
        useTabCount: useMetricsTabCount,
        gate: { procedure: metricstreamContract.listMetricNamesAcrossStreams },
      },
      load: () =>
        import("./components/signals/MetricsSignalsTab").then((m) => ({
          default: m.MetricsSignalsTab,
        })),
    }),
    // Options lists of this plugin's health-check collector fields.
    ...metricstreamOptionsResolverExtensions().map((metadata) =>
      ext.metadata(OptionsResolverSlot, {
        // `<plugin>.<list>` -> `options.<list>` (the scope adds the plugin id).
        id: `options.${metadata.resolver.slice(metadata.resolver.indexOf(".") + 1)}`,
        metadata,
      }),
    ),
    // Compact "Metrics" card on the catalog system detail page listing the
    // streams linked to the system. Lazy - only loads when a system-detail page
    // renders (and the card self-hides when the system has no linked streams).
    // System hub: metrics section of the Signals tab.
    ...metricstreamSystemHubExtensions,
    // `metricstream.metric` data source for system dashboards (editor lazy).
    metricDashboardDataSource,
  ],
  // Settings > Organization > Telemetry > streams: the section is served on its
  // own page (`metricstreamRoutes.routes.home`), gated by the section's gate. The list
  // opens for `manage` (or a team owner/editor/creator grant); create, tokens
  // and settings stay gated per-action inside. Read-only callers use the
  // stream detail pages and the Signals explorer.
  settings: {
    sections: [
      {
        contribution: metricstreamSettingsSection,
        load: () =>
        import("./pages/MetricStreamListPage").then((m) => ({
          default: m.MetricStreamListPage,
        })),
      },
    ],
  },
  routes: [
    {
      route: metricstreamRoutes.routes.detail,
      // Its charts and lists follow the time range of the top bar.
      scope: { time: true },
      load: () =>
        import("./pages/MetricStreamDetailPage").then((m) => ({
          default: m.MetricStreamDetailPage,
        })),
      // Read, or a team grant on streams (what the detail page needs).
      gate: {
        any: [
          { anyRule: [metricstreamAccess.read] },
          { procedure: metricstreamContract.createStream },
        ],
      },
    },
  ],
});

export * from "./api";
