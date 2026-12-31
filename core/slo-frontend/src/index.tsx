import {
  HomeSectionSlot,
  IaLandingStatSlot,
  createFrontendPlugin,
  extensionScope,
} from "@checkstack/frontend-api";
import { defineTourChapters } from "@checkstack/tips-common";
import {
  sloRoutes,
  pluginMetadata,
  sloContract,
} from "@checkstack/slo-common";
import { sloSystemHubExtensions } from "./system-hub";
import { slosIndexGate } from "./gates";
import { SystemSloBadge } from "./components/SystemSloBadge";
import { CatalogBrowseSloDataFiller } from "./components/CatalogBrowseSloDataFiller";
import { SloLandingStat } from "./components/SloLandingStat";
import { sloObjectivesDataSource } from "./dashboards/extensions";
import { sloOverviewTemplatePanels } from "./dashboards/template-panels";
import { sloBreachEvidence } from "./problem-evidence";
import { defineStoryLinkResolver } from "@checkstack/problems-common";
import { SLO_STORY_NAMESPACE } from "@checkstack/slo-common";
import { resolveSloLinks } from "./story-links";
import {
  SystemStateBadgesSlot,
  CatalogBrowseDataBoundarySlot,
} from "@checkstack/catalog-common";
import { sloTourContribution } from "@checkstack/slo-common";
import { MaintenanceApi } from "@checkstack/maintenance-common";
import { CatalogApi } from "@checkstack/catalog-common";
import { ProblemsApi } from "@checkstack/problems-common";
import { triageContract } from "@checkstack/triage-common";
import { HomeReliabilitySection } from "./home/HomeReliabilitySection";

const ext = extensionScope({ plugin: pluginMetadata });


export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: sloRoutes.routes.overview,
      load: () =>
        import("./pages/SlosPage").then((m) => ({
          default: m.SlosPage,
        })),
      // One index for viewing and managing SLOs. Read-gated; create, edit
      // and delete are gated per action on the contract (team-scoped users
      // with a system or SLO grant see them).
      gate: slosIndexGate,
    },
    {
      route: sloRoutes.routes.create,
      // The full-page editor for a new SLO (`?system=<id>` preselects the
      // system). Gated on the create procedure: a team-scoped manager of a
      // system (the `create.parent` gate) reaches it without a global rule.
      load: () =>
        import("./pages/SloEditorPage").then((m) => ({
          default: m.SloEditorPage,
        })),
      gate: { procedure: sloContract.createObjective },
    },
    {
      route: sloRoutes.routes.edit,
      // The same editor for an existing SLO, gated on its update procedure
      // (the objective's manage grant, global or inherited from its system).
      load: () =>
        import("./pages/SloEditorPage").then((m) => ({
          default: m.SloEditorPage,
        })),
      gate: { procedure: sloContract.updateObjective },
    },
    {
      route: sloRoutes.routes.detail,
      load: () =>
        import("./pages/SloDetailPage").then((m) => ({
          default: m.SloDetailPage,
        })),
      // Read-gated; anonymous holds this by default (isPublic), admin-revocable.
      // `getObjective` is object-scoped: a team grant on THIS objective opens
      // it without the global read rule. (The overview stays global-only:
      // `listObjectives` is a `global: true` read, so a capability there would
      // reveal a page whose list call is refused.)
      gate: { procedure: sloContract.getObjective },
    },
  ],
  extensions: [
    defineTourChapters({ scope: ext, contribution: sloTourContribution }),
    sloBreachEvidence,
    defineStoryLinkResolver({ scope: ext, namespace: SLO_STORY_NAMESPACE, resolve: resolveSloLinks }),
    // Home's "Reliability" region (lower band): SLOs of the systems in view by
    // error budget left, recurring problems and the next maintenance windows.
    // The section is the SLO list; recurring problems, maintenance and system
    // names are parts it leaves out when the caller may not read them.
    ext.slot(HomeSectionSlot, {
      id: "home-reliability",
      reads: [sloContract.listObjectives, triageContract.getScopeSystemIds],
      optionalReads: [
        triageContract.getHomePreferences,
        ProblemsApi.contract.listRecurringProblems,
        MaintenanceApi.contract.getMaintenanceWindowsForRange,
        CatalogApi.contract.listSystems,
      ],
      component: HomeReliabilitySection,
      metadata: {
        id: "reliability",
        band: "lower",
        title: "Reliability",
        hideable: true,
        order: 30,
      },
    }),
    ext.slot(IaLandingStatSlot, {
      id: "landing.breaching-count",
      component: SloLandingStat,
      reads: [sloContract.listObjectives],
      metadata: { routeIds: [sloRoutes.routes.overview.id] },
    }),
    // System dashboard data source (dashboards plugin slot).
    sloObjectivesDataSource,
    sloOverviewTemplatePanels,
    ext.slot(SystemStateBadgesSlot, {
      id: "system-state-badge",
      component: SystemSloBadge,
      // Reads its own objectives off the catalog browse bulk read when present.
      optionalReads: [
        sloContract.getObjectivesForSystem,
        sloContract.getBulkObjectivesForSystems,
      ],
    }),
    // Bulk-fills the catalog browse tree with SLO objectives keyed on the whole
    // visible systemIds set, so the per-row SystemSloBadges read from context
    // instead of each firing getObjectivesForSystem — eliminating the N+1.
    ext.slot(CatalogBrowseDataBoundarySlot, {
      id: "catalog.browse-slo-data",
      component: CatalogBrowseSloDataFiller,
      // Wraps the browse tree: it must render its children for everyone.
      optionalReads: [sloContract.getBulkObjectivesForSystems],
    }),
    // System hub: SLOs tab, Overview card and "New SLO".
    ...sloSystemHubExtensions,
  ],
});
