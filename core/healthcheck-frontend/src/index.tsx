import { AutomationEntityLinkSlot } from "@checkstack/automation-common";
import { triageContract } from "@checkstack/triage-common";
import { resourceManagedByReads } from "@checkstack/auth-frontend";
import { defineTourChapters } from "@checkstack/tips-common";
import {
  IaLandingStatSlot,
  NavItemDecoratorSlot,
  createFrontendPlugin,
  extensionScope,
} from "@checkstack/frontend-api";
import { buildHealthCheckEntityLinkResolvers } from "./automation-entity-links";
import { NavItemHealthDecorator } from "./components/NavItemHealthDecorator";
import { HealthCheckLandingStat } from "./components/HealthCheckLandingStat";
import { SystemHealthCheckAssignment } from "./components/SystemHealthCheckAssignment";
import { CatalogBrowseHealthCheckDataFiller } from "./components/CatalogBrowseHealthCheckDataFiller";
import { SystemHealthBadge } from "./components/SystemHealthBadge";
import { CatalogBrowseHealthBadgeDataFiller } from "./components/CatalogBrowseHealthBadgeDataFiller";
import { HealthCheckConfigAccessMeta } from "./components/HealthCheckConfigAccessMeta";
import {
  healthCheckAccess,
  healthCheckContract,
} from "@checkstack/healthcheck-common";
import type { Gate } from "@checkstack/common";
import { autoChartExtension } from "./auto-charts/extension";
import { healthChecksIndexGate } from "./gates";
import {
  healthMetricsDataSource,
  healthStatusDataSource,
} from "./dashboards/extensions";
import { healthcheckOverviewTemplatePanels } from "./dashboards/template-panels";
import { healthCheckSystemHubExtensions } from "./system-hub";
import { healthCheckProblemEvidence } from "./problems/HealthCheckProblemEvidence";
import { healthStoryLinkResolver } from "./problems/story-links";
import { healthcheckDisplayNames } from "./definition-names";
import { healthStatusPageExtensions } from "./status-page/extensions";

import {
  CatalogApi,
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
import { FIRST_STEPS_CHAPTER_ID } from "@checkstack/tips-common";
import { useHasAssignedCheck } from "./first-steps-done";
import { healthcheckTourContribution } from "@checkstack/healthcheck-common";

const ext = extensionScope({ plugin: pluginMetadata });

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

// Export hooks for reusable data fetching
export { useHealthCheckData } from "./hooks";

/**
 * One loader for the run history and the run history with a run selected: the
 * shell shares a page between routes that pass the same `load`, so opening a
 * run keeps the list's page, date range and scroll instead of remounting it.
 */
const loadHistoryDetailPage = () =>
  import("./pages/HealthCheckHistoryDetailPage").then((m) => ({
    default: m.HealthCheckHistoryDetailPage,
  }));

export default createFrontendPlugin({
  metadata: pluginMetadata,
  // Names for the ids this plugin owns: collectors, check types, result fields.
  displayNames: healthcheckDisplayNames,
  // `/healthcheck/config?tab=configure` -> Settings > Platform > Health check settings.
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
      // See `healthChecksIndexGate` (shared with the links into the index).
      scope: { environment: true },
      gate: healthChecksIndexGate,
    },
    {
      route: healthcheckRoutes.routes.create,
      // The one-page editor for a new check (type chips first; `?strategy=`,
      // `?system=` prefill it; onboarding and empty states link here).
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
      scope: { environment: true, time: true },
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
      scope: { environment: true, time: true },
      gate: managerGate,
    },
    {
      route: healthcheckRoutes.routes.historyDetail,
      load: loadHistoryDetailPage,
      scope: { time: true },
      // Same manager gate as the history list; the per-configuration data
      // procs authorize the (configuration, system) pair server-side.
      gate: managerGate,
    },
    {
      route: healthcheckRoutes.routes.historyRun,
      load: loadHistoryDetailPage,
      scope: { time: true },
      // Same manager gate as the detail route - a team manager can open a run.
      gate: managerGate,
    },
  ],
  extensions: [
    defineTourChapters({ scope: ext, contribution: healthcheckTourContribution, stepDone: { [`${FIRST_STEPS_CHAPTER_ID}/attach-check`]: useHasAssignedCheck, } }),
    // The problem page renders health-check problem evidence (then vs now).
    healthCheckProblemEvidence,
    // Where a health-check problem story points (the check, the stored run).
    healthStoryLinkResolver,
    // The status-page widgets healthcheck owns, drawn in the builder preview.
    // The public page loads the same list from the lean public remote.
    ...healthStatusPageExtensions,
    ext.slot(IaLandingStatSlot, {
      id: "landing.failing-count",
      component: HealthCheckLandingStat,
      reads: [
        CatalogApi.contract.listSystems,
        healthCheckContract.getBulkSystemHealthMatrix,
        healthCheckContract.getConfigurations,
      ],
      metadata: { routeIds: [healthcheckRoutes.routes.config.id] },
    }),
    // Built-in custom result viewers (precedence 0: a plugin may outrank them).
    // Results of an automation name the health check they are about.
    ext.metadata(AutomationEntityLinkSlot, {
      id: "automation-entity-links",
      reads: [healthCheckContract.getConfigurations],
      metadata: { buildLinkResolvers: buildHealthCheckEntityLinkResolvers },
    }),
    ext.slot(ResultViewerSlot, {
      id: "result-viewer.tls-certificate-chain",
      metadata: { viewerKind: tlsCertificateChainViewer.id, precedence: 0 },
      load: () =>
        import("./components/result-viewers/CustomResultViewers").then((m) => ({
          default: m.TlsCertificateChainViewer,
        })),
    }),
    ext.slot(ResultViewerSlot, {
      id: "result-viewer.dns-records",
      metadata: { viewerKind: dnsRecordsViewer.id, precedence: 0 },
      load: () =>
        import("./components/result-viewers/CustomResultViewers").then((m) => ({
          default: m.DnsRecordsViewer,
        })),
    }),
    ext.slot(ResultViewerSlot, {
      id: "result-viewer.sql-result-grid",
      metadata: { viewerKind: sqlResultGridViewer.id, precedence: 0 },
      load: () =>
        import("./components/result-viewers/CustomResultViewers").then((m) => ({
          default: m.SqlResultGridViewer,
        })),
    }),
    // Status glyph before a starred / recent system in the sidebar.
    ext.slot(NavItemDecoratorSlot, {
      id: "nav-item.system-health",
      component: NavItemHealthDecorator,
      reads: [
        healthCheckContract.getBulkSystemHealthStatus,
        triageContract.getIssues,
      ],
      metadata: { resourceType: catalogResourceTypes.system },
    }),
    // System dashboard data sources (dashboards plugin slot).
    healthMetricsDataSource,
    healthcheckOverviewTemplatePanels,
    healthStatusDataSource,
    ext.slot(SystemStateBadgesSlot, {
      id: "system-health-badge",
      component: SystemHealthBadge,
      reads: [healthCheckContract.getSystemHealthStatus],
    }),
    ext.slot(CatalogBrowseHealthSlot, {
      id: "catalog.browse-health",
      reads: [healthCheckContract.getBulkSystemHealthStatus],
      // Lazy: only loads when the catalog browse/manage view mounts the slot.
      load: () =>
        import("./components/CatalogBrowseHealthFiller").then((m) => ({
          default: m.CatalogBrowseHealthFiller,
        })),
    }),
    // System hub: Checks tab, Overview card and "New health check".
    ...healthCheckSystemHubExtensions,
    ext.slot(CatalogSystemActionsSlot, {
      id: "catalog.system-actions",
      component: SystemHealthCheckAssignment,
      // The count chip is an addition to the wayfinding link.
      optionalReads: [healthCheckContract.getBulkAssignedHealthCheckCounts],
    }),
    // Bulk-fills the catalog browse/manage tree so the per-row health-check
    // action reads its gate + assigned-count from context once, instead of each
    // row running two access hooks + a counts query (the Systems tab lag).
    // Eager (not lazy) so the bulk health provider is in place before the
    // first row renders and no badge falls back to its singular RPC.
    ext.slot(CatalogBrowseDataBoundarySlot, {
      id: "catalog.browse-health-badge-data",
      component: CatalogBrowseHealthBadgeDataFiller,
      // Wraps the browse tree, so it renders for everyone; the bulk read is
      // gated on its own and a caller who cannot read health gets no badge.
      optionalReads: [healthCheckContract.getBulkSystemHealthStatus],
    }),
    ext.slot(CatalogBrowseDataBoundarySlot, {
      id: "catalog.browse-healthcheck-data",
      component: CatalogBrowseHealthCheckDataFiller,
      // A data boundary: without the counts the rows resolve them themselves.
      optionalReads: [healthCheckContract.getBulkAssignedHealthCheckCounts],
    }),
    // Auto-generated charts based on schema metadata
    autoChartExtension,
    // Health check's own config detail slot, filled with auth's generic
    // ResourceManagedBy here so auth-frontend (platform) never imports the
    // health-check domain.
    ext.slot(HealthCheckConfigDetailsSlot, {
      id: "config-access-meta",
      component: HealthCheckConfigAccessMeta,
      // The inherited-from systems are an addition to the managed-by line.
      optionalReads: [
        healthCheckContract.getConfigurationAssignments,
        ...resourceManagedByReads,
      ],
    }),
  ],
});
