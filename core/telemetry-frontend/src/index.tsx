import { telemetrySourceFailingEvidence } from "./problem-evidence";
import { defineStoryLinkResolver } from "@checkstack/problems-common";
import { TELEMETRY_STORY_NAMESPACE } from "@checkstack/telemetry-common";
import { TELEMETRY_SOURCE_TYPE_NAMES } from "./story-links";
import { resolveSourceTypeNames, resolveTelemetryLinks } from "./story-links";
import { defineTourChapters } from "@checkstack/tips-common";
import {
  createFrontendPlugin,
  defineFieldRenderer,
  extensionScope,
  FieldRendererSlot,
} from "@checkstack/frontend-api";
import {
  pluginMetadata,
  telemetryRoutes,
  telemetrySettingsPage,
  telemetrySampleRateKind,
  SIGNALS_EXPLORER_GATE,
} from "@checkstack/telemetry-common";
import { SampleRateField } from "./components/SampleRateField";
import { telemetryTourContribution } from "@checkstack/telemetry-common";

const ext = extensionScope({ plugin: pluginMetadata });


/**
 * Telemetry platform frontend plugin. It exposes the global "Sources" page (all
 * source instances the caller may read, across every stream and signal) under
 * the Reliability nav group, alongside the in-context `StreamSourcesSection`
 * embed that owning stream plugins (logstream, metricstream, ...) mount on their
 * detail pages.
 *
 * The Sources page is a settings surface: it opens for whoever may create a
 * source (`telemetry.manage` or a team owner/editor/creator grant; the gate is
 * the `createSource` procedure). Create/edit/rotate/delete are still gated
 * per-action inside the page via `useProcedureAccess` / `useResourceAccess` /
 * `useGatedMutation`. Creating and editing a source happen on the full-page
 * source editor (settings sub-routes `sourceCreate` / `sourceEdit`). A caller who can only read sources sees no settings page.
 *
 * `signals` registers the source-changed signal so its `resourceKey` scopes
 * cache invalidation to the changed instance; list queries opt back into
 * whole-plugin refresh with `signalScope: "plugin"`.
 */
const loadSources = () =>
  import("./pages/SourcesPage").then((m) => ({
    default: m.SourcesPage,
  }));

// The full-page source editor (Settings > Telemetry > New source / a source).
const loadSourceCreate = () =>
  import("./pages/SourceEditorPage").then((m) => ({
    default: m.SourceCreatePage,
  }));
const loadSourceEdit = () =>
  import("./pages/SourceEditorPage").then((m) => ({
    default: m.SourceEditPage,
  }));

const loadSignalsPage = () =>
  import("./pages/signals/SignalsPage").then((m) => ({
    default: m.SignalsPage,
  }));

export default createFrontendPlugin({
  metadata: pluginMetadata,
  // The names of the source types ("Prometheus scrape"), for `DefinitionName`.
  displayNames: [
    {
      namespace: TELEMETRY_SOURCE_TYPE_NAMES,
      noun: "source type",
      resolve: ({ client }) => resolveSourceTypeNames({ client }),
    },
  ],
  settings: {
    pages: [
      {
        descriptor: telemetrySettingsPage,
        sectionLayout: "tabs",
        // Sources section. The stream sections are contributed by the stream
        // plugins on their own routes.
        load: loadSources,
        // Gated by the descriptor: create on `createSource`, edit on
        // `updateSource` (both team-scopable, so a team creator / editor
        // reaches the editor without the global manage rule).
        subRouteLoads: {
          "/source/new": loadSourceCreate,
          "/source/:sourceId": loadSourceEdit,
        },
      },
    ],
  },
  routes: [
    // Explore > Signals: each tab gates itself on its stream type (global rule
    // OR any team grant), and the page shows an empty state when no tab is
    // readable. The entry shows only to visitors who could read at least one
    // tab (`SIGNALS_EXPLORER_GATE`).
    {
      route: telemetryRoutes.routes.signals,
      load: loadSignalsPage,
      scope: { environment: true, time: true },
      gate: SIGNALS_EXPLORER_GATE,
    },
    {
      route: telemetryRoutes.routes.signalsKind,
      load: loadSignalsPage,
      scope: { environment: true, time: true },
      // Unlisted deep link: the page itself shows the empty state.
      gate: { public: true },
    },
  ],
  extensions: [
    defineTourChapters({ scope: ext, contribution: telemetryTourContribution }),
    telemetrySourceFailingEvidence,
    defineStoryLinkResolver({ scope: ext, namespace: TELEMETRY_STORY_NAMESPACE, resolve: resolveTelemetryLinks }),
    // Every sample rate (a fraction stored 0 to 1) is edited as a percentage.
    ext.slot(FieldRendererSlot, {
      id: "field-renderer.sample-rate",
      ...defineFieldRenderer({ kind: telemetrySampleRateKind, component: SampleRateField }),
    }),
  ],
});

// The embed and its supporting types are the plugin's public surface: owning
// stream plugins import `StreamSourcesSection` from this package entry.
export { StreamSourcesSection } from "./components/StreamSourcesSection";
export type { StreamSourcesSectionProps } from "./components/StreamSourcesSection";
export * from "./api";
// The shared settings form of the log, metric and trace streams.
export { StreamSettingsSchemaForm } from "./components/StreamSettingsSchemaForm";
export type { StreamSettingsSchemaFormProps } from "./components/StreamSettingsSchemaForm";
// The create dialog shared by the log, metric and trace streams.
export { CreateStreamDialog } from "./components/CreateStreamDialog";
export type { CreateStreamDialogProps, CreateStreamInput } from "./components/CreateStreamDialog";
// Sample rate input (fraction stored, percent shown) for bespoke stream editors.
export { SampleRateInput } from "./components/SampleRateField";
export type { SampleRateInputProps } from "./components/SampleRateField";
// Shared scope line of the "Logs, metrics and traces" tabs (stream plugins render it).
export { SignalsScopeNotice } from "./components/SignalsScopeNotice";
// The single empty state of a "Logs, metrics and traces" tab without any stream.
export { NoStreamsState } from "./components/NoStreamsState";
// The Settings tab of a stream: many sections, one save bar.
export {
  StreamSettingsPage,
  useStreamSettingsPart,
  type StreamSettingsPart,
} from "./components/StreamSettingsPage";
// "New source", on the page of a stream that has none.
export { AddSourceHint, type AddSourceHintProps } from "./components/AddSourceHint";

// Presentational card listing a system's linked streams for one signal, used by
// each stream plugin's Signals-tab section on the system hub so the
// Logs/Metrics/Traces cards share identical chrome.
export {
  LinkedStreamsCard,
  type LinkedStreamsCardProps,
  type LinkedStreamItem,
} from "./components/LinkedStreamsCard";

// The list page of the log, metric and trace streams. The plugin supplies the
// reads and its numbers.
export { StreamListPage } from "./pages/StreamListPage";
export type {
  ListedStream,
  ListedStreamSummary,
  StreamListFact,
  StreamListPageProps,
} from "./pages/StreamListPage";

// Shared pieces of the log, metric and trace stream settings/overview tabs.
export { StreamDangerZone } from "./components/StreamDangerZone";
export type { StreamDangerZoneProps } from "./components/StreamDangerZone";
export { StreamLinkedSystems } from "./components/StreamLinkedSystems";
export type {
  StreamLinkedSystemsProps,
  StreamLinksQuery,
} from "./components/StreamLinkedSystems";
export { StreamImportantEventsTimeline } from "./components/StreamImportantEventsTimeline";
export type {
  StreamImportantEventsTimelineProps,
  StreamEventVisual,
  StreamTimelineEvent,
} from "./components/StreamImportantEventsTimeline";

// "Load older" below a list whose newest page refreshes by itself.
export { useOlderPages, type OlderPages, type ListPage } from "./lib/useOlderPages";
export { LoadOlderFooter, NewerItemsButton } from "./components/OlderPagesControls";
