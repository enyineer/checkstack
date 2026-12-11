import {
  IaLandingStatSlot,
  NavItemDecoratorSlot,
  createFrontendPlugin,
  extensionScope,
} from "@checkstack/frontend-api";
import { NavItemHealthDecorator } from "./components/NavItemHealthDecorator";
import { HealthCheckLandingStat } from "./components/HealthCheckLandingStat";
import { SystemHealthCheckAssignment } from "./components/SystemHealthCheckAssignment";
import { CatalogBrowseHealthCheckDataFiller } from "./components/CatalogBrowseHealthCheckDataFiller";
import { SystemHealthBadge } from "./components/SystemHealthBadge";
import { HealthCheckConfigAccessMeta } from "./components/HealthCheckConfigAccessMeta";
import { healthCheckAccess, healthCheckContract } from "@checkstack/healthcheck-common";
import type { Gate } from "@checkstack/common";
import { autoChartExtension } from "./auto-charts/extension";
import {
  healthMetricsDataSource,
  healthStatusDataSource,
} from "./dashboards/extensions";
import { healthCheckSystemHubExtensions } from "./system-hub";
import { healthCheckProblemEvidence } from "./problems/HealthCheckProblemEvidence";

import {
  CatalogSystemActionsSlot,
  CatalogBrowseDataBoundarySlot,
  SystemStateBadgesSlot,
  CatalogBrowseHealthSlot,
  catalogResourceTypes,
} from "@checkstack/catalog-common";
import {
  healthcheckRoutes,
  healthcheckLegacyRedirects,
  healthCheckSettingsPage,
  pluginMetadata,
  HealthCheckConfigDetailsSlot,
  ResultViewerSlot,
  dnsRecordsViewer,
  sqlResultGridViewer,
  tlsCertificateChainViewer,
} from "@checkstack/healthcheck-common";
import {
  FIRST_STEPS_CHAPTER_ID,
} from "@checkstack/tips-common";
import { useHasAssignedCheck } from "./first-steps-done";
import { healthcheckTourContribution } from "@checkstack/healthcheck-common";

const ext = extensionScope(pluginMetadata);

/**
 * The manager surfaces of the health check editor: global `configuration.manage`
 * (a guest holding it keeps its verdict), OR a team grant on a health check
 * (`updateConfiguration`), OR manage on a SYSTEM (`associateSystem`, whose
 * `catalog.system` parent gate admits a system's owning team).
 */
const managerGate: Gate = {
  any: [
    { anyRule: [healthCheckAccess.configuration.manage] },
    { procedure: healthCheckContract.updateConfiguration },
    { procedure: healthCheckContract.associateSystem },
  ],
};

// Export slot definitions for other plugins to use
export {
  HealthCheckDiagramSlot,
  type HealthCheckDiagramSlotContext,
  HealthCheckEditorSectionSlot,
  AssignmentSettingsSectionSlot,
  type HealthCheckEditorSectionContext,
  type AssignmentSettingsSectionContext,
  type EditorSavePart,
  type RegisterEditorPart,
  createDiagramExtensionFactory,
  type TypedAggregatedBucket,
} from "./slots";
export { useEditorPartRegistration } from "./components/editor/editor-parts";
// Deep link into an editor section: `<edit route>#${sectionAnchor("more")}`.
export { sectionAnchor } from "./components/editor/editor-sections.logic";



// Export hooks for reusable data fetching
export { useHealthCheckData } from "./hooks";
export { useStrategySchemas } from "./auto-charts/useStrategySchemas";

export default createFrontendPlugin({
  metadata: pluginMetadata,
  // `/healthcheck/config?tab=configure` -> Settings > Platform > Health checks.
  redirects: [...healthcheckLegacyRedirects],
  settings: {
    pages: [
      {
        descriptor: healthCheckSettingsPage,
        sectionLayout: "stack",
        load: () =>
          import("./pages/HealthCheckSettingsPage").then((m) => ({
            default: m.HealthCheckSettingsPage,
          })),
      },
    ],
  },
  routes: [
    {
      route: healthcheckRoutes.routes.config,
      load: () =>
        import("./pages/HealthChecksPage").then((m) => ({
          default: m.HealthChecksPage,
        })),
      // The health check index is a READ surface (D16): a `configuration.read`
      // holder opens the list (create/edit/pause/delete are gated per action
      // inside the page). Team-scoped managers reach it too: a grant on a
      // health check (`updateConfiguration`) or on a SYSTEM
      // (`getSystemConfigurations`, the system-read-gated call behind the
      // catalog's per-system "Manage health checks" link, whose filtered view
      // loads through it).
      gate: {
        any: [
          { anyRule: [healthCheckAccess.configuration.read] },
          { procedure: healthCheckContract.getSystemConfigurations },
          { procedure: healthCheckContract.updateConfiguration },
        ],
      },
    },
    {
      route: healthcheckRoutes.routes.create,
      // The one-page editor for a new check (type chips first; `?strategy=`,
      // `?systemId=` and the quick start's router state prefill it).
      load: () =>
        import("./pages/HealthCheckEditorPage").then((m) => ({
          default: m.HealthCheckEditorPage,
        })),
      // Team-scoped manager gate: a health-check creator, or anyone who
      // manages the target system (the backend authorizes create/assign via a
      // `catalog.system` parent gate), reaches the create flow without the
      // global manage rule.
      gate: managerGate,
    },
    {
      route: healthcheckRoutes.routes.edit,
      load: () =>
        import("./pages/HealthCheckEditorPage").then((m) => ({
          default: m.HealthCheckEditorPage,
        })),
      // A team grant on the check, or manage on a SYSTEM: the editor hosts the
      // per-system settings ("Where it runs"), whose writes the backend
      // authorizes via a `catalog.system` parent gate. The check itself renders
      // read-only for system managers.
      gate: managerGate,
    },
    {
      route: healthcheckRoutes.routes.checkRuns,
      load: () =>
        import("./pages/CheckRunsPage").then((m) => ({
          default: m.CheckRunsPage,
        })),
      // Same manager gate as the run history: the backend scopes the runs to
      // the checks and systems the caller manages.
      gate: managerGate,
    },
    {
      route: healthcheckRoutes.routes.history,
      load: () =>
        import("./pages/HealthChecksPage").then((m) => ({
          default: m.HealthCheckRunsPage,
        })),
      // Detailed run history is a MANAGER surface: global manage, a team
      // grant on a configuration, or manage on a SYSTEM (a system's owning
      // team sees its runs) - matches the page gate and the backend's
      // handler-side authorization of getDetailedHistory.
      gate: managerGate,
    },
    {
      route: healthcheckRoutes.routes.historyDetail,
      load: () =>
        import("./pages/HealthCheckHistoryDetailPage").then((m) => ({
          default: m.HealthCheckHistoryDetailPage,
        })),
      // Same manager gate as the history list; the per-configuration data
      // procs authorize the (configuration, system) pair server-side.
      gate: managerGate,
    },
    {
      route: healthcheckRoutes.routes.historyRun,
      load: () =>
        import("./pages/HealthCheckHistoryDetailPage").then((m) => ({
          default: m.HealthCheckHistoryDetailPage,
        })),
      // Same manager gate as the detail route - a team manager can open a run.
      gate: managerGate,
    },
  ],
  tour: {
    contribution: healthcheckTourContribution,
        stepDone: {
          [`${FIRST_STEPS_CHAPTER_ID}/attach-check`]: useHasAssignedCheck,
        },
  },
  extensions: [
    // The problem page renders health-check problem evidence (then vs now).
    healthCheckProblemEvidence,
    ext.slot(IaLandingStatSlot, {
      id: "landing.failing-count",
      component: HealthCheckLandingStat,
      metadata: { routeIds: [healthcheckRoutes.routes.config.id] },
    }),
    // Built-in custom result viewers (rank 0: a plugin may outrank them).
    ext.slot(ResultViewerSlot, {
      id: "result-viewer.tls-certificate-chain",
      metadata: { viewerKind: tlsCertificateChainViewer.id, rank: 0 },
      load: () =>
        import("./components/result-viewers/CustomResultViewers").then((m) => ({
          default: m.TlsCertificateChainViewer,
        })),
    }),
    ext.slot(ResultViewerSlot, {
      id: "result-viewer.dns-records",
      metadata: { viewerKind: dnsRecordsViewer.id, rank: 0 },
      load: () =>
        import("./components/result-viewers/CustomResultViewers").then((m) => ({
          default: m.DnsRecordsViewer,
        })),
    }),
    ext.slot(ResultViewerSlot, {
      id: "result-viewer.sql-result-grid",
      metadata: { viewerKind: sqlResultGridViewer.id, rank: 0 },
      load: () =>
        import("./components/result-viewers/CustomResultViewers").then((m) => ({
          default: m.SqlResultGridViewer,
        })),
    }),
    // Status glyph before a starred / recent system in the sidebar.
    ext.slot(NavItemDecoratorSlot, {
      id: "nav-item.system-health",
      component: NavItemHealthDecorator,
      metadata: { resourceType: catalogResourceTypes.system },
    }),
    // System dashboard data sources (dashboards plugin slot).
    healthMetricsDataSource,
    healthStatusDataSource,
    ext.slot(SystemStateBadgesSlot, {
      id: "system-health-badge",
      component: SystemHealthBadge,
    }),
    ext.slot(CatalogBrowseHealthSlot, {
      id: "catalog.browse-health",
      // Lazy: only loads when the catalog browse/manage view mounts the slot.
      load: () =>
        import("./components/CatalogBrowseHealthFiller").then((m) => ({
          default: m.CatalogBrowseHealthFiller,
        })),
    }),
    // System hub: Checks tab, Overview card and "Add health check".
    ...healthCheckSystemHubExtensions,
    ext.slot(CatalogSystemActionsSlot, {
      id: "catalog.system-actions",
      component: SystemHealthCheckAssignment,
    }),
    // Bulk-fills the catalog browse/manage tree so the per-row health-check
    // action reads its gate + assigned-count from context once, instead of each
    // row running two access hooks + a counts query (the Systems tab lag).
    ext.slot(CatalogBrowseDataBoundarySlot, {
      id: "catalog.browse-healthcheck-data",
      component: CatalogBrowseHealthCheckDataFiller,
    }),
    // Auto-generated charts based on schema metadata
    autoChartExtension,
    // Health check's own config detail slot, filled with auth's generic
    // ResourceManagedBy here so auth-frontend (platform) never imports the
    // health-check domain.
    ext.slot(HealthCheckConfigDetailsSlot, {
      id: "config-access-meta",
      component: HealthCheckConfigAccessMeta,
    }),
  ],
});
