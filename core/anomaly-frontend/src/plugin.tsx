import { metricAnomalyEvidence } from "./problem-evidence";
import { defineStoryLinkResolver } from "@checkstack/problems-common";
import { ANOMALY_STORY_NAMESPACE } from "@checkstack/anomaly-common";
import { resolveAnomalyLinks } from "./story-links";
import { defineTourChapters } from "@checkstack/tips-common";
import {
  createFrontendPlugin,
  IaLandingStatSlot,
  FieldRendererSlot,
  defineFieldRenderer,
  extensionScope,
} from "@checkstack/frontend-api";
import {
  SystemStateBadgesSlot,
  CatalogBrowseDataBoundarySlot,
  catalogSystemTarget,
} from "@checkstack/catalog-common";
import {
  FollowDetailsSlot,
  followDetails,
} from "@checkstack/notification-common";
import {
  AssignmentSettingsSectionSlot,
  HealthCheckApi,
  HealthCheckEditorSectionSlot,
} from "@checkstack/healthcheck-common";
import {
  AnomalyApi,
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

const ext = extensionScope({ plugin: pluginMetadata });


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
      // History reads the top bar's time range, so the picker is shown.
      scope: { environment: true, time: true },
    },
  ],
  extensions: [
    defineTourChapters({ scope: ext, contribution: anomalyTourContribution }),
    metricAnomalyEvidence,
    defineStoryLinkResolver({ scope: ext, namespace: ANOMALY_STORY_NAMESPACE, resolve: resolveAnomalyLinks }),
    ext.slot(IaLandingStatSlot, {
      id: "landing.open-count",
      component: AnomalyLandingStat,
      reads: [AnomalyApi.contract.getAnomalyCounts],
      metadata: { routeIds: [anomalyRoutes.routes.index.id] },
    }),
    ext.slot(SystemStateBadgesSlot, {
      id: "system-badge",
      component: SystemAnomalyBadge,
      reads: [AnomalyApi.contract.getAnomalies],
    }),
    // Bulk-fills the catalog browse/manage tree so the per-row anomaly badges
    // read an O(1) lookup from context instead of each instantiating two live
    // query observers + scanning the anomaly arrays (the SystemsTab mount cost).
    ext.slot(CatalogBrowseDataBoundarySlot, {
      id: "catalog.browse-anomaly-data",
      component: CatalogBrowseAnomalyDataFiller,
      // Optional: the filler always renders the tree it wraps; without the
      // read the badges simply show nothing.
      optionalReads: [AnomalyApi.contract.getAnomalies],
    }),
    // System hub: Anomalies tab.
    ...anomalySystemHubExtensions,
    // Health check editor: check-level "Anomaly defaults" and the per-system
    // "Anomaly exceptions", both saved by the editor's one Save. Lazy so the
    // settings forms load only when the editor renders the section.
    ext.slot(HealthCheckEditorSectionSlot, {
      id: "editor.anomaly-defaults",
      reads: [AnomalyApi.contract.getAnomalyConfig],
      // The field picker's labels: without them the form has no field rows.
      optionalReads: [
        HealthCheckApi.contract.getConfiguration,
        HealthCheckApi.contract.getCollectors,
        HealthCheckApi.contract.getStrategies,
      ],
      load: () =>
        import("./components/AnomalyDefaultsSection").then((m) => ({
          default: m.AnomalyDefaultsSection,
        })),
    }),
    ext.slot(AssignmentSettingsSectionSlot, {
      id: "editor.anomaly-exceptions",
      reads: [
        AnomalyApi.contract.getAnomalyAssignmentConfig,
        AnomalyApi.contract.getAnomalyConfig,
      ],
      optionalReads: [
        HealthCheckApi.contract.getConfiguration,
        HealthCheckApi.contract.getCollectors,
        HealthCheckApi.contract.getStrategies,
      ],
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
      reads: [AnomalyApi.contract.getAnomalies],
      // The caller's own mutes (signed-in only); a guest sees the field list.
      optionalReads: [AnomalyApi.contract.listAnomalyNotificationMutes],
      metadata: followDetails({
        alertType: anomalyAlertType,
        target: catalogSystemTarget,
        component: AnomalyFieldMuteList,
      }),
    }),
  ],
});

