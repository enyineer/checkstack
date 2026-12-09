import {
  createFrontendPlugin,
  createSlotExtension,
} from "@checkstack/frontend-api";
import { Cable, Radio } from "lucide-react";
import {
  pluginMetadata,
  telemetryAccess,
  telemetryResourceTypes,
  telemetryRoutes,
  telemetrySettingsPage,
  SourceConfigSlot,
  LOG_TO_METRIC_SOURCE_TYPE_ID,
  LOG_TO_TRACE_SOURCE_TYPE_ID,
  TELEMETRY_SOURCE_CHANGED,
  canSeeSignalsExplorer,
} from "@checkstack/telemetry-common";
import { tourChaptersExtension } from "@checkstack/tips-common";
import { telemetryTourContribution } from "@checkstack/telemetry-common";

/**
 * Telemetry platform frontend plugin. It exposes the global "Sources" page (all
 * source instances the caller may read, across every stream and signal) under
 * the Reliability nav group, alongside the in-context `StreamSourcesSection`
 * embed that owning stream plugins (logstream, metricstream, ...) mount on their
 * detail pages.
 *
 * The Sources route is a settings surface: it opens for `telemetry.manage`
 * (create/edit/rotate/delete are still gated per-action inside the page via
 * `useProcedureAccess` / `useResourceAccess` / `useGatedMutation`). Sources are
 * team-scopable, so `manageCapability` admits a team owner/editor/creator of
 * `telemetry.source` - the objectType MUST be that team-scopable type (the CI
 * guard checks it). A caller who can only read sources sees no settings page.
 *
 * `signals` registers the source-changed signal so its `resourceKey` scopes
 * cache invalidation to the changed instance; list queries opt back into
 * whole-plugin refresh with `meta: { signalScope: "plugin" }`.
 */
const loadSources = () =>
  import("./pages/SourcesPage").then((m) => ({
    default: m.SourcesPage,
  }));

const loadSignalsPage = () =>
  import("./pages/signals/SignalsPage").then((m) => ({
    default: m.SignalsPage,
  }));

export default createFrontendPlugin({
  metadata: pluginMetadata,
  settings: {
    pages: [{ descriptor: telemetrySettingsPage, sectionLayout: "tabs" }],
  },
  signals: [TELEMETRY_SOURCE_CHANGED],
  routes: [
    {
      // Settings > Organization > Telemetry, Sources section. The stream
      // sections are contributed by the stream plugins on their own routes.
      route: telemetryRoutes.routes.sources,
      load: loadSources,
      accessRule: telemetryAccess.manage,
      manageCapability: {
        objectType: telemetryResourceTypes.source,
      },
      nav: {
        icon: Cable,
        accessRule: telemetryAccess.manage,
      },
    },
    // Explore > Signals. No route-level rule: each tab gates itself on its
    // stream type (global rule OR any team grant), and the page shows an empty
    // state when no tab is readable. The nav entry only shows to visitors who
    // could read at least one tab (`canSeeSignalsExplorer`).
    {
      route: telemetryRoutes.routes.signals,
      load: loadSignalsPage,
      scope: { environment: true, time: true },
      nav: { icon: Radio, isVisible: canSeeSignalsExplorer },
    },
    {
      route: telemetryRoutes.routes.signalsKind,
      load: loadSignalsPage,
      scope: { environment: true, time: true },
    },
    {
      route: telemetryRoutes.routes.section,
      load: loadSources,
      accessRule: telemetryAccess.manage,
      manageCapability: {
        objectType: telemetryResourceTypes.source,
      },
    },
  ],
  // Bespoke config editors for the platform's built-in DERIVE source types. Each
  // filler matches the generic source dialog's config section by the type's
  // qualified id (single-sourced in telemetry-common), giving the derive types a
  // real input-stream picker instead of the schema-driven DynamicForm.
  extensions: [
    tourChaptersExtension({ id: "telemetry.tour", contribution: telemetryTourContribution }),
    createSlotExtension(SourceConfigSlot, {
      id: "telemetry.log-to-metric-config",
      metadata: { sourceTypeId: LOG_TO_METRIC_SOURCE_TYPE_ID },
      load: () =>
        import("./components/derive/LogToMetricConfig").then((m) => ({
          default: m.LogToMetricConfig,
        })),
    }),
    createSlotExtension(SourceConfigSlot, {
      id: "telemetry.log-to-trace-config",
      metadata: { sourceTypeId: LOG_TO_TRACE_SOURCE_TYPE_ID },
      load: () =>
        import("./components/derive/LogToTraceConfig").then((m) => ({
          default: m.LogToTraceConfig,
        })),
    }),
  ],
});

// The embed and its supporting types are the plugin's public surface: owning
// stream plugins import `StreamSourcesSection` from this package entry.
export { StreamSourcesSection } from "./components/StreamSourcesSection";
export type { StreamSourcesSectionProps } from "./components/StreamSourcesSection";
export * from "./api";
// Shared scope line of the Signals explorer tabs (stream plugins render it).
export { SignalsScopeNotice } from "./components/SignalsScopeNotice";
