import {
  AutomationEntityLinkSlot,
  AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER,
} from "@checkstack/automation-common";
import { defineTourChapters } from "@checkstack/tips-common";
import { defineStoryLinkResolver } from "@checkstack/problems-common";
import { CATALOG_STORY_NAMESPACE } from "@checkstack/catalog-common";
import { resolveCatalogStoryLinks } from "./story-links";
import { resolveStateEntityOptions } from "./automation-options-resolvers";
import { buildCatalogEntityLinkResolvers } from "./automation-entity-links";
import {
  accessApiRef,
  createFrontendPlugin,
  useApi,
  defineOptionsResolverExtension,
  extensionScope,
  OptionsResolverSlot,
  TopBarScopeSlot,
} from "@checkstack/frontend-api";
import {
  catalogContract,
  catalogRoutes,
  pluginMetadata,
  catalogAccess,
  catalogResourceTypes,
  CatalogSystemActionsSlot,
  CatalogSystemBulkActionsSlot,
  catalogLegacyRedirects,
  SystemSettingsSectionsSlot,
  SystemActionsSlot,
  SystemTabIds,
  SystemTabsSlot,
  type SystemActionState,
} from "@checkstack/catalog-common";
import { resolveRoute } from "@checkstack/common";
import { StatusPageScopeSourceSlot } from "@checkstack/status-page-common";
import {
  TriageNoSystemsSlot,
  TriageOwnerAssignSlot,
  WallLinkEnvironmentPickerSlot,
} from "@checkstack/triage-common";
import {
  resourceManagedByReads,
  resourceNamesReads,
} from "@checkstack/auth-frontend";
import { HomeWelcomeCard } from "./components/HomeWelcomeCard";
import { OwnerAssignLink } from "./components/OwnerAssignLink";
import { StreamSystemLinksFiller } from "./components/StreamSystemLinksFiller";
import {
  StreamSystemLinksSlot,
  telemetryContract,
  telemetryRoutes,
} from "@checkstack/telemetry-common";
import { WallLinkEnvironmentPicker } from "./components/WallLinkEnvironmentPicker";
import { loadSystemMemoryButton } from "@checkstack/ai-frontend";
import { AiApi } from "@checkstack/ai-common";
import { AuthApi } from "@checkstack/auth-common";
import { loadCatalogStatusPageScope } from "./status-page-scope-source";
import { OrganizationDefaultEnvironmentReporter } from "./components/OrganizationDefaultEnvironmentReporter";
import { automationSystemHubExtensions } from "./automation-hub/system-hub";
import { problemsSystemHubExtensions } from "./problems-hub/system-hub";
import { BulkScopeToTeamSystems } from "./components/BulkScopeToTeamSystems";
import { ScopeSystemToTeamAction } from "./components/ScopeSystemToTeamAction";

import { Server, FolderTree } from "lucide-react";
import { SubjectKindSlot } from "@checkstack/notification-common";
import {
  FIRST_STEPS_CHAPTER_ID,
} from "@checkstack/tips-common";
import { useHasSystem } from "./first-steps-done";
import { catalogTourContribution } from "@checkstack/catalog-common";

const ext = extensionScope({ plugin: pluginMetadata });

/** Offered to who may add a telemetry source. */
function useAddTelemetrySourceAction(): SystemActionState {
  const accessApi = useApi(accessApiRef);
  const { allowed } = accessApi.useGateAccess({
    procedure: telemetryContract.createSource,
  });
  return {
    visible: allowed,
    label: "Add a telemetry source",
    href: resolveRoute(telemetryRoutes.routes.sources),
  };
}

const addTelemetrySourceAction = ext.metadata(SystemActionsSlot, {
  id: "system-action.add-telemetry-source",
  metadata: {
    placement: "menu",
    order: 20,
    group: "monitor",
    useAction: useAddTelemetrySourceAction,
  },
});

const loadSystemHub = () =>
  import("./components/system-hub/SystemHubPage").then((m) => ({
    default: m.SystemHubPage,
  }));

/** One editor page for creating, cloning and editing an environment. */
const loadEnvironmentEditor = () =>
  import("./pages/EnvironmentEditorPage").then((m) => ({
    default: m.EnvironmentEditorPage,
  }));

export const catalogPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      // Systems landing: browse table plus the management mode
      // (`?configure=1`), which replaced the old `/catalog/config` page.
      route: catalogRoutes.routes.home,
      load: () =>
        import("./components/systems/SystemsPage").then((m) => ({
          default: m.SystemsPage,
        })),
      // Visible to anyone who can list systems: the global read rule, or a
      // team grant on a system (the list is filtered to what they can read).
      scope: { environment: true },
      gate: { procedure: catalogContract.listSystems },
    },
    {
      route: catalogRoutes.routes.groups,
      load: () =>
        import("./components/systems/GroupsPage").then((m) => ({
          default: m.GroupsPage,
        })),
      gate: { anyRule: [catalogAccess.group.read] },
    },
    {
      route: catalogRoutes.routes.environments,
      load: () =>
        import("./components/systems/EnvironmentsPage").then((m) => ({
          default: m.EnvironmentsPage,
        })),
      gate: { anyRule: [catalogAccess.environment.read] },
    },
    {
      // "New system": the full-page create editor (`?cloneFrom=` clones). A
      // system is EDITED on its hub's Settings tab.
      route: catalogRoutes.routes.createSystem,
      load: () =>
        import("./pages/SystemCreatePage").then((m) => ({
          default: m.SystemCreatePage,
        })),
      // Contract-derived: the global manage rule or a team `creator` grant.
      gate: { procedure: catalogContract.createSystem },
    },
    {
      route: catalogRoutes.routes.createEnvironment,
      load: loadEnvironmentEditor,
      // Environment creators, and system creators (`alsoAcceptCreatorOf`).
      gate: { procedure: catalogContract.createEnvironment },
    },
    {
      route: catalogRoutes.routes.editEnvironment,
      load: loadEnvironmentEditor,
      // The global rule or a team grant on some environment; the page then
      // checks THIS environment (`updateEnvironment`'s per-instance verdict).
      gate: { procedure: catalogContract.updateEnvironment },
    },
    {
      route: catalogRoutes.routes.systemDetail,
      load: loadSystemHub,
      // Open to everyone (as before): the hub's own procedures gate the data
      // per system (`system.read`, anonymous holds it by default).
      scope: { environment: true },
      gate: { public: true },
      // Starrable; visits land in Recent (label follows renames).
      recent: { resourceType: catalogResourceTypes.system, idParam: "systemId" },
    },
    {
      route: catalogRoutes.routes.systemTab,
      load: loadSystemHub,
      scope: { environment: true },
      gate: { public: true },
      recent: { resourceType: catalogResourceTypes.system, idParam: "systemId" },
    },
  ],
  // Query-aware redirects: the old management page (`?tab=` / `?action=`)
  // and the old per-system incident / maintenance history pages.
  redirects: [...catalogLegacyRedirects],
  extensions: [
    defineStoryLinkResolver({
      scope: ext,
      namespace: CATALOG_STORY_NAMESPACE,
      resolve: resolveCatalogStoryLinks,
    }),
    defineTourChapters({ scope: ext, contribution: catalogTourContribution, stepDone: { [`${FIRST_STEPS_CHAPTER_ID}/add-system`]: useHasSystem } }),
    // System hub: the Problems tab (open problems of every kind on the system).
    ...problemsSystemHubExtensions,
    // System hub: the Automations tab (recent automation runs for the system).
    // Automation is a platform plugin, so catalog fills its own slot with it.
    ...automationSystemHubExtensions,
    // Notification subject kinds emitted by catalog (see catalog-common's
    // `createSystemSubject` / `createGroupSubject`), so the notification bell
    // and page render kind-appropriate icons.
    ext.metadata(SubjectKindSlot, {
      id: "subject-kind.system",
      metadata: {
        kind: `${pluginMetadata.pluginId}.system`,
        label: "System",
        icon: Server,
      },
    }),
    ext.metadata(SubjectKindSlot, {
      id: "subject-kind.group",
      metadata: {
        kind: `${pluginMetadata.pluginId}.group`,
        label: "Group",
        icon: FolderTree,
      },
    }),
    // The top bar's environment picker (global scope `env`). Catalog owns
    // environments, so the shell takes the picker from this slot.
    ext.slot(TopBarScopeSlot, {
      id: "topbar.environment",
      metadata: { kind: "environment" },
      // The picker lists environments (renders nothing without them).
      reads: [catalogContract.listEnvironments],
      load: () =>
        import("./components/EnvironmentScopePicker").then((m) => ({
          default: m.EnvironmentScopePicker,
        })),
    }),
    // Reports the organization's default environment. A headless shell filler
    // (not the picker) so kiosk and wall views, which have no top bar, apply it.
    ext.headless({
      id: "shell.default-environment",
      component: OrganizationDefaultEnvironmentReporter,
      reads: [catalogContract.listEnvironments],
    }),
    // The automation `state` condition's entity picker lists systems.
    ext.metadata(OptionsResolverSlot, {
      id: "options.state-entities",
      metadata: defineOptionsResolverExtension({
        resolver: AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER,
        resolve: resolveStateEntityOptions,
      }),
    }),
    // Automation pages show system ids (artifact keys) as named system links.
    ext.metadata(AutomationEntityLinkSlot, {
      id: "automation-entity-links",
      // The resolver lists the systems the caller can read.
      reads: [catalogContract.listSystems],
      metadata: { buildLinkResolvers: buildCatalogEntityLinkResolvers },
    }),
    // Platform surfaces (status page, auth, AI) never import the catalog
    // domain. Catalog wires their generic building blocks into its own slots
    // and supplies its data to their platform-owned slots instead.
    ext.metadata(StatusPageScopeSourceSlot, {
      id: "status-page-scope-source",
      metadata: { loadScopeOptions: loadCatalogStatusPageScope },
    }),
    // Triage (platform) cannot import environments: the wall-link create
    // dialog takes its environment picker from this slot.
    ext.slot(WallLinkEnvironmentPickerSlot, {
      id: "wall-link-environment-picker",
      component: WallLinkEnvironmentPicker,
      reads: [catalogContract.listEnvironments],
    }),
    // Home before the first system exists: how to start.
    ext.slot(TriageNoSystemsSlot, {
      id: "home-welcome",
      component: HomeWelcomeCard,
    }),
    // Home's "No owning team" row says "Assign" through this slot, only for callers
    // who may manage the system (triage cannot import the catalog).
    ext.slot(TriageOwnerAssignSlot, {
      id: "triage-owner-assign",
      component: OwnerAssignLink,
    }),
    // Telemetry (platform) cannot import the catalog: the "Linked systems"
    // section of a log / metric / trace stream's Settings tab takes its system
    // picker from this slot.
    ext.slot(StreamSystemLinksSlot, {
      id: "stream-system-links",
      component: StreamSystemLinksFiller,
      // The picker lists systems for the suggestion chips only.
      optionalReads: [
        catalogContract.listSystems,
        ...resourceManagedByReads,
        ...resourceNamesReads,
        // The "why can't I edit this" notice (MissingAccessNotice).
        AuthApi.contract.explainAccess,
        AuthApi.contract.getMyTeams,
      ],
    }),
    ext.slot(CatalogSystemBulkActionsSlot, {
      id: "system-bulk-scope-to-team",
      component: BulkScopeToTeamSystems,
      // The team list loads only once the dialog opens.
      optionalReads: [AuthApi.contract.getTeams],
    }),
    ext.slot(CatalogSystemActionsSlot, {
      id: "system-scope-to-team",
      component: ScopeSystemToTeamAction,
      // The team list loads only once the dialog opens.
      optionalReads: [AuthApi.contract.getTeams],
    }),
    // The logs, metrics and traces tab is a container: the stream plugins (logs, metrics,
    // traces) each add a section; the tab shows when any of them has content.
    ext.metadata(SystemTabsSlot, {
      id: "system-tab.signals",
      metadata: {
        id: SystemTabIds.signals,
        label: "Logs, metrics and traces",
        order: 60,
        kind: "container",
        configurable: true,
        emptyState: {
          title: "No logs, metrics or traces yet",
          things: "logs, metrics or traces",
          description:
            "Open the settings of a stream and add this system under Linked systems. Its data then shows here.",
          action: addTelemetrySourceAction,
        },
      },
    }),
    // Permission-gated "Assistant memories" button (hidden without
    // ai.memory.read), code-split by the AI plugin's loader. Lives in the
    // hub's Settings tab.
    ext.slot(SystemSettingsSectionsSlot, {
      id: "system-settings.ai-memories",
      metadata: { order: 50, title: "Assistant memory" },
      // The section is the memory list: hidden for who may not read it.
      reads: [AiApi.contract.listMemories],
      load: () =>
        loadSystemMemoryButton().then(({ default: SystemMemoryButton }) => ({
          default: ({ system }) => (
            <SystemMemoryButton systemId={system.id} systemName={system.name} />
          ),
        })),
    }),
  ],
});

export * from "./api";

// Reusable "Preview as: <environment>" picker + its DOM-free helpers, so host
// plugins can let config authors preview `x-templatable` fields against a
// catalog environment's custom fields.
export { EnvironmentPreviewPicker } from "./components/EnvironmentPreviewPicker";
export {
  SystemPreviewPicker,
  type PreviewSystem,
} from "./components/SystemPreviewPicker";
