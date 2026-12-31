import { createFrontendPlugin, extensionScope } from "@checkstack/frontend-api";
import { defineTourChapters } from "@checkstack/tips-common";
import {
  CatalogApi,
  CatalogGroupRowSlot,
  SystemRailSectionsSlot,
} from "@checkstack/catalog-common";
import { AuthApi } from "@checkstack/auth-common";
import { TeamDetailSectionsSlot } from "@checkstack/auth-common";
import { IncidentActionsSlot } from "@checkstack/incident-common";
import {
  ProblemActionsSlot,
  ProblemNoticeSlot,
} from "@checkstack/problems-common";
import {
  oncallContract,
  oncallRoutes,
  oncallTourContribution,
  pluginMetadata,
} from "@checkstack/oncall-common";

const ext = extensionScope({ plugin: pluginMetadata });

/** One loader for the create and edit routes, so switching keeps the page mounted. */
const loadScheduleEditor = () =>
  import("./pages/ScheduleEditorPage").then((m) => ({
    default: m.ScheduleEditorPage,
  }));
const loadPolicyEditor = () =>
  import("./pages/PolicyEditorPage").then((m) => ({
    default: m.PolicyEditorPage,
  }));

export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      // Read-gated by the contract: a team-scoped user with a grant on one
      // schedule reaches the list too (it shows what they may read).
      route: oncallRoutes.routes.schedules,
      load: () =>
        import("./pages/SchedulesPage").then((m) => ({
          default: m.SchedulesPage,
        })),
      gate: { procedure: oncallContract.listSchedules },
    },
    {
      // Read-gated by the contract; rows are limited to systems the caller reads.
      route: oncallRoutes.routes.pages,
      load: () =>
        import("./pages/PagesPage").then((m) => ({ default: m.PagesPage })),
      gate: { procedure: oncallContract.listPages },
    },
    {
      route: oncallRoutes.routes.pageDetail,
      load: () =>
        import("./pages/PageDetailPage").then((m) => ({
          default: m.PageDetailPage,
        })),
      gate: { procedure: oncallContract.getPage },
    },
    {
      route: oncallRoutes.routes.scheduleCreate,
      load: loadScheduleEditor,
      gate: { procedure: oncallContract.createSchedule },
    },
    {
      route: oncallRoutes.routes.scheduleEdit,
      load: loadScheduleEditor,
      gate: { procedure: oncallContract.getSchedule },
    },
    {
      route: oncallRoutes.routes.policies,
      load: () =>
        import("./pages/PoliciesPage").then((m) => ({
          default: m.PoliciesPage,
        })),
      gate: { procedure: oncallContract.listPolicies },
    },
    {
      // Instance-wide setting: the contract gates it on the global policy
      // manage rule (a team grant does not reveal it).
      route: oncallRoutes.routes.pagingSync,
      load: () =>
        import("./pages/PagingSyncPage").then((m) => ({
          default: m.PagingSyncPage,
        })),
      gate: { procedure: oncallContract.listPagingSyncTargets },
    },
    {
      route: oncallRoutes.routes.policyCreate,
      load: loadPolicyEditor,
      gate: { procedure: oncallContract.createPolicy },
    },
    {
      route: oncallRoutes.routes.policyEdit,
      load: loadPolicyEditor,
      gate: { procedure: oncallContract.getPolicy },
    },
  ],
  extensions: [
    defineTourChapters({ scope: ext, contribution: oncallTourContribution }),
    // "On call" in the right rail of a system's page.
    ext.slot(SystemRailSectionsSlot, {
      id: "system-rail.oncall",
      reads: [oncallContract.whoIsOnCallForSystem],
      // The link to open alerts and the alert button (whose question names
      // the system) are enrichments.
      optionalReads: [oncallContract.listPages, CatalogApi.contract.getSystem],
      load: () =>
        import("./components/OnCallCard").then((m) => ({
          default: m.SystemOnCallRailSection,
        })),
      metadata: { order: 10, title: "On call" },
    }),
    // "Alert the people on call" in the problem page header, and on an incident page.
    ext.slot(ProblemActionsSlot, {
      id: "problem-actions.page-oncall",
      optionalReads: [
        oncallContract.whoIsOnCallForSystem,
        CatalogApi.contract.getSystem,
      ],
      load: () =>
        import("./components/PageOnCallSlots").then((m) => ({
          default: m.ProblemPageOnCallAction,
        })),
    }),
    // Why nobody was alerted for a problem, on its page.
    ext.slot(ProblemNoticeSlot, {
      id: "problem-notices.oncall",
      reads: [oncallContract.whoIsOnCallForSystem, oncallContract.listPages],
      load: () =>
        import("./components/ProblemOnCallNotice").then((m) => ({
          default: m.ProblemOnCallNotice,
        })),
    }),
    ext.slot(IncidentActionsSlot, {
      id: "incident-details.page-oncall",
      optionalReads: [
        oncallContract.whoIsOnCallForSystem,
        CatalogApi.contract.getSystem,
      ],
      load: () =>
        import("./components/PageOnCallSlots").then((m) => ({
          default: m.IncidentPageOnCallAction,
        })),
    }),
    // "On call" on a team's page.
    ext.slot(TeamDetailSectionsSlot, {
      id: "team.oncall",
      reads: [oncallContract.whoIsOnCallForTeam],
      load: () =>
        import("./components/OnCallCard").then((m) => ({
          default: m.TeamOnCallSection,
        })),
    }),
    // "On call" column of the groups table (one bulk read for all rows).
    ext.slot(CatalogGroupRowSlot, {
      id: "group-row.oncall",
      reads: [oncallContract.whoIsOnCallForGroups],
      load: () =>
        import("./components/OnCallCard").then((m) => ({
          default: m.GroupOnCallCell,
        })),
    }),
  ],
});

export { OncallApi } from "./api";
// Enrichment only: names of systems, groups and teams label attachments.
export const oncallOptionalReads = [
  CatalogApi.contract.listSystems,
  CatalogApi.contract.listGroups,
  AuthApi.contract.getTeams,
] as const;
