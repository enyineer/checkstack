import { lazy, Suspense } from "react";
import { metricAnomalyEvidence } from "./problem-evidence";
import {
  createFrontendPlugin,
  IaLandingStatSlot,
  FieldRendererSlot,
  defineFieldRenderer,
  extensionScope,
} from "@checkstack/frontend-api";
import {
  AssignmentIDENodeSlot,
  AssignmentIDEPanelSlot,
  HealthCheckConfigIDENodeSlot,
  HealthCheckConfigIDEPanelSlot,
  type AssignmentIDEContext,
  type HealthCheckConfigIDEContext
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
  anomalyAccess,
  pluginMetadata,
  anomalyRoutes,
  anomalyAlertType,
  anomalyRelativeChangeKind,
} from "@checkstack/anomaly-common";
import { SystemAnomalyBadge } from "./components/SystemAnomalyBadge";
import { CatalogBrowseAnomalyDataFiller } from "./components/CatalogBrowseAnomalyDataFiller";
import { anomalySystemHubExtensions } from "./system-hub";
import { AnomalyFieldMuteList } from "./components/AnomalyFieldMuteList";
import { IDETreeNode } from "@checkstack/ui";
import { Activity } from "lucide-react";
import { AnomalyLandingStat } from "./components/AnomalyLandingStat";
import { RelativeChangeField } from "./components/RelativeChangeField";
import { anomalyTourContribution } from "@checkstack/anomaly-common";

const ext = extensionScope(pluginMetadata);


// Heavy IDE panels — lazy-loaded so they stay out of the initial bundle and
// load only when their IDE node is actually selected (the eager guards below
// decide that), not whenever the IDE panel slot renders.
const AnomalyTemplatePanel = lazy(() =>
  import("./components/AnomalyTemplatePanel").then((m) => ({
    default: m.AnomalyTemplatePanel,
  })),
);
const AnomalyConfigPanel = lazy(() =>
  import("./components/AnomalyConfigPanel").then((m) => ({
    default: m.AnomalyConfigPanel,
  })),
);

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
      gate: { anyRule: [anomalyAccess.feed.read] },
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
    ext.slot(HealthCheckConfigIDENodeSlot, {
      id: "config-ide.node",
      component: (context: HealthCheckConfigIDEContext) => (
        <IDETreeNode
          nodeId={`anomaly-template:${context.configurationId}`}
          label="Anomaly defaults"
          icon={Activity}
          selected={context.selectedNode === `anomaly-template:${context.configurationId}`}
          onClick={() => context.onSelectNode(`anomaly-template:${context.configurationId}`)}
        />
      ),
    }),
    ext.slot(HealthCheckConfigIDEPanelSlot, {
      id: "config-ide.panel",
      component: (context: HealthCheckConfigIDEContext) => {
        if (!context.selectedNode?.startsWith("anomaly-template:")) {
          return <></>;
        }
        return (
          <Suspense fallback={null}>
            <AnomalyTemplatePanel context={context} />
          </Suspense>
        );
      },
    }),
    ext.slot(AssignmentIDENodeSlot, {
      id: "assignment-ide.node",
      component: (context: AssignmentIDEContext) => (
        <IDETreeNode
          nodeId={`anomaly:${context.configurationId}`}
          label="Anomaly exceptions"
          icon={Activity}
          selected={context.selectedNode === `anomaly:${context.configurationId}`}
          onClick={() => context.onSelectNode(`anomaly:${context.configurationId}`)}
          indent
        />
      ),
    }),
    ext.slot(AssignmentIDEPanelSlot, {
      id: "assignment-ide.panel",
      component: (context: AssignmentIDEContext) => {
        if (!context.selectedNode?.startsWith("anomaly:")) {
          return <></>;
        }
        return (
          <Suspense fallback={null}>
            <AnomalyConfigPanel context={context} />
          </Suspense>
        );
      },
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

