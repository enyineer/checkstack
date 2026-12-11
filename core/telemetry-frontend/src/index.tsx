import { telemetrySourceFailingEvidence } from "./problem-evidence";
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

const ext = extensionScope(pluginMetadata);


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
 * `useGatedMutation`. A caller who can only read sources sees no settings page.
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
    pages: [
      {
        descriptor: telemetrySettingsPage,
        sectionLayout: "tabs",
        // Sources section. The stream sections are contributed by the stream
        // plugins on their own routes.
        load: loadSources,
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
  tour: { contribution: telemetryTourContribution },
  extensions: [
    telemetrySourceFailingEvidence,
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
export { CreateStreamForm } from "./components/CreateStreamForm";
export type { CreateStreamFormProps, CreateStreamInput } from "./components/CreateStreamForm";
// Sample rate input (fraction stored, percent shown) for bespoke stream editors.
export { SampleRateInput } from "./components/SampleRateField";
export type { SampleRateInputProps } from "./components/SampleRateField";
// Shared scope line of the Signals explorer tabs (stream plugins render it).
export { SignalsScopeNotice } from "./components/SignalsScopeNotice";
