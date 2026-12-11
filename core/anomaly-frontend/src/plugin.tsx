import { metricAnomalyEvidence } from "./problem-evidence";
import {
  createFrontendPlugin,
  IaLandingStatSlot,
  FieldRendererSlot,
  defineFieldRenderer,
  extensionScope,
} from "@checkstack/frontend-api";
import {
  AssignmentSettingsSectionSlot,
  HealthCheckEditorSectionSlot,
} from "@checkstack/healthcheck-frontend";
import {
  SystemStateBadgesSlot,
  CatalogBrowseDataBoundarySlot,
  catalogSystemTarget,
} from "@checkstack/catalog-common";
import {
  FollowDetailsSlot,
  followDetails,
} from "@checkstack/notification-frontend";
import {
  pluginMetadata,
  anomalyRoutes,
  anomalyAlertType,
  anomalyRelativeChangeKind,
} from "@checkstack/anomaly-common";
import { SystemAnomalyBadge } from "./components/SystemAnomalyBadge";
import { CatalogBrowseAnomalyDataFiller } from "./components/CatalogBrowseAnomalyDataFiller";
import { anomalySystemHubExtensions } from "./system-hub";
import { anomaliesIndexGate } from "./gates";
import { AnomalyFieldMuteList } from "./components/AnomalyFieldMuteList";
import { AnomalyLandingStat } from "./components/AnomalyLandingStat";
import { RelativeChangeField } from "./components/RelativeChangeField";
import { anomalyTourContribution } from "@checkstack/anomaly-common";

const ext = extensionScope(pluginMetadata);


export const plugin = createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: anomalyRoutes.routes.index,
      load: () =>
        import("./pages/AnomaliesPage").then((m) => ({
          default: m.AnomaliesPage,
        })),
      // The feed read is a default rule (not team-scoped); the Rules tab is
      // additionally gated per health check by its own procedure.
      gate: anomaliesIndexGate,
    },
  ],
  tour: { contribution: anomalyTourContribution },
  extensions: [
    metricAnomalyEvidence,
    ext.slot(IaLandingStatSlot, {
      id: "landing.open-count",
      component: AnomalyLandingStat,
      metadata: { routeIds: [anomalyRoutes.routes.index.id] },
    }),
    ext.slot(SystemStateBadgesSlot, {
      id: "system-badge",
      component: SystemAnomalyBadge,
    }),
    // Bulk-fills the catalog browse/manage tree so the per-row anomaly badges
    // read an O(1) lookup from context instead of each instantiating two live
    // query observers + scanning the anomaly arrays (the SystemsTab mount cost).
    ext.slot(CatalogBrowseDataBoundarySlot, {
      id: "catalog.browse-anomaly-data",
      component: CatalogBrowseAnomalyDataFiller,
    }),
    // System hub: Anomalies tab.
    ...anomalySystemHubExtensions,
    // Health check editor: check-level "Anomaly defaults" and the per-system
    // "Anomaly exceptions", both saved by the editor's one Save. Lazy so the
    // settings forms load only when the editor renders the section.
    ext.slot(HealthCheckEditorSectionSlot, {
      id: "editor.anomaly-defaults",
      load: () =>
        import("./components/AnomalyDefaultsSection").then((m) => ({
          default: m.AnomalyDefaultsSection,
        })),
    }),
    ext.slot(AssignmentSettingsSectionSlot, {
      id: "editor.anomaly-exceptions",
      load: () =>
        import("./components/AnomalyExceptionsSection").then((m) => ({
          default: m.AnomalyExceptionsSection,
        })),
    }),
    // A relative change floor (a fraction of the baseline) is edited as a
    // percentage wherever the per-field anomaly form is rendered.
    ext.slot(FieldRendererSlot, {
      id: "field-renderer.relative-change",
      ...defineFieldRenderer({ kind: anomalyRelativeChangeKind, component: RelativeChangeField }),
    }),
    // Per-metric mute list shown for the anomaly alert type inside a
    // system's Follow menu.
    ext.metadata(FollowDetailsSlot, {
      id: "follow-details.anomaly-system",
      metadata: followDetails({
        alertType: anomalyAlertType,
        target: catalogSystemTarget,
        component: AnomalyFieldMuteList,
      }),
    }),
  ],
});

