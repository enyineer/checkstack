import { AutomationOptionsResolverSlot } from "@checkstack/automation-common";
import { buildCatalogAutomationResolvers } from "./automation-options-resolvers";
import {
  createFrontendPlugin,
  createSlotExtension,
  ShellHeadlessSlot,
  TopBarScopeSlot,
} from "@checkstack/frontend-api";
import {
  catalogRoutes,
  pluginMetadata,
  catalogAccess,
  catalogResourceTypes,
  CatalogSystemActionsSlot,
  CatalogSystemBulkActionsSlot,
  CatalogBrowseDataBoundarySlot,
  catalogLegacyRedirects,
  SystemSettingsSectionsSlot,
  SystemTabIds,
  SystemTabsSlot,
} from "@checkstack/catalog-common";
import { StatusPageScopeSourceSlot } from "@checkstack/status-page-common";
import { WallLinkEnvironmentPickerSlot } from "@checkstack/triage-common";
import { WallLinkEnvironmentPicker } from "./components/WallLinkEnvironmentPicker";
import { loadSystemMemoryButton } from "@checkstack/ai-frontend";
import { loadCatalogStatusPageScope } from "./status-page-scope-source";
import { OrganizationDefaultEnvironmentReporter } from "./components/OrganizationDefaultEnvironmentReporter";
import { automationSystemHubExtensions } from "./automation-hub/system-hub";
import { BrowseSubscriptionStatusFiller } from "./components/BrowseSubscriptionStatusFiller";
import { BulkScopeToTeamSystems } from "./components/BulkScopeToTeamSystems";
import { ScopeSystemToTeamAction } from "./components/ScopeSystemToTeamAction";

import { Server, FolderTree, Boxes } from "lucide-react";
import { registerSubjectKind } from "@checkstack/notification-frontend";
import {
  FIRST_STEPS_CHAPTER_ID,
  tourChaptersExtension,
} from "@checkstack/tips-common";
import { useHasSystem } from "./first-steps-done";
import { catalogTourContribution } from "@checkstack/catalog-common";

// Notification subject kinds emitted by catalog (see catalog-common's
// `createSystemSubject` / `createGroupSubject`). Registered at module load
// so the notification bell + page render kind-appropriate icons.
registerSubjectKind(`${pluginMetadata.pluginId}.system`, {
  label: "System",
  icon: Server,
});
registerSubjectKind(`${pluginMetadata.pluginId}.group`, {
  label: "Group",
  icon: FolderTree,
});

const loadSystemHub = () =>
  import("./components/system-hub/SystemHubPage").then((m) => ({
    default: m.SystemHubPage,
  }));

export const catalogPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  // No APIs needed - components use usePluginClient() directly
  apis: [],
  routes: [
    {
      // Systems landing: browse table plus the management mode
      // (`?configure=1`), which replaced the old `/catalog/config` page.
      route: catalogRoutes.routes.home,
      load: () =>
        import("./components/systems/SystemsPage").then((m) => ({
          default: m.SystemsPage,
        })),
      nav: {
        icon: Server,
        // Visible to anyone who can view systems in the catalog.
        accessRule: catalogAccess.system.read,
      },
    },
    {
      route: catalogRoutes.routes.groups,
      load: () =>
        import("./components/systems/GroupsPage").then((m) => ({
          default: m.GroupsPage,
        })),
      nav: { icon: FolderTree, accessRule: catalogAccess.group.read },
    },
    {
      route: catalogRoutes.routes.environments,
      load: () =>
        import("./components/systems/EnvironmentsPage").then((m) => ({
          default: m.EnvironmentsPage,
        })),
      nav: { icon: Boxes, accessRule: catalogAccess.environment.read },
    },
    {
      route: catalogRoutes.routes.systemDetail,
      load: loadSystemHub,
      // Starrable; visits land in Recent (label follows renames).
      recent: { resourceType: catalogResourceTypes.system, idParam: "systemId" },
    },
    {
      route: catalogRoutes.routes.systemTab,
      load: loadSystemHub,
      recent: { resourceType: catalogResourceTypes.system, idParam: "systemId" },
    },
  ],
  // Query-aware redirects: the old management page (`?tab=` / `?action=`)
  // and the old per-system incident / maintenance history pages.
  redirects: [...catalogLegacyRedirects],
  extensions: [
    tourChaptersExtension({
      id: "catalog.tour",
      contribution: catalogTourContribution,
      stepDone: { [`${FIRST_STEPS_CHAPTER_ID}/add-system`]: useHasSystem },
    }),
    // System hub: the Automations tab (recent automation runs for the system).
    // Automation is a platform plugin, so catalog fills its own slot with it.
    ...automationSystemHubExtensions,
    // The top bar's environment picker (global scope `env`). Catalog owns
    // environments, so the shell takes the picker from this slot.
    createSlotExtension(TopBarScopeSlot, {
      id: "catalog.topbar.environment",
      metadata: { kind: "environment" },
      load: () =>
        import("./components/EnvironmentScopePicker").then((m) => ({
          default: m.EnvironmentScopePicker,
        })),
    }),
    // Reports the organization's default environment. A headless shell filler
    // (not the picker) so kiosk and wall views, which have no top bar, apply it.
    createSlotExtension(ShellHeadlessSlot, {
      id: "catalog.shell.default-environment",
      component: OrganizationDefaultEnvironmentReporter,
    }),
    createSlotExtension(AutomationOptionsResolverSlot, {
      id: "catalog.automation-options-resolvers",
      component: () => null,
      metadata: { buildResolvers: buildCatalogAutomationResolvers },
    }),
    // Platform surfaces (status page, auth, AI) never import the catalog
    // domain. Catalog wires their generic building blocks into its own slots
    // and supplies its data to their platform-owned slots instead.
    createSlotExtension(StatusPageScopeSourceSlot, {
      id: "catalog.status-page-scope-source",
      component: () => null,
      metadata: { loadScopeOptions: loadCatalogStatusPageScope },
    }),
    // Triage (platform) cannot import environments: the wall-link create
    // dialog takes its environment picker from this slot.
    createSlotExtension(WallLinkEnvironmentPickerSlot, {
      id: "catalog.wall-link-environment-picker",
      component: WallLinkEnvironmentPicker,
    }),
    // Notification platform: one shared subscription-status query for the whole
    // browse tree (removes the per-bell N+1). Catalog supplies its own targets.
    createSlotExtension(CatalogBrowseDataBoundarySlot, {
      id: "catalog.browse-subscription-status",
      component: BrowseSubscriptionStatusFiller,
    }),
    createSlotExtension(CatalogSystemBulkActionsSlot, {
      id: "catalog.system-bulk-scope-to-team",
      component: BulkScopeToTeamSystems,
    }),
    createSlotExtension(CatalogSystemActionsSlot, {
      id: "catalog.system-scope-to-team",
      component: ScopeSystemToTeamAction,
    }),
    // The "Signals" tab is a container: the stream plugins (logs, metrics,
    // traces) each add a section; the tab shows when any of them has content.
    createSlotExtension(SystemTabsSlot, {
      id: "catalog.system-tab.signals",
      component: () => null,
      metadata: {
        id: SystemTabIds.signals,
        label: "Signals",
        order: 60,
        kind: "container",
        configurable: true,
      },
    }),
    // Permission-gated "Assistant memories" button (hidden without
    // ai.memory.read), code-split by the AI plugin's loader. Lives in the
    // hub's Settings tab.
    createSlotExtension(SystemSettingsSectionsSlot, {
      id: "catalog.system-settings.ai-memories",
      metadata: { order: 50, title: "Assistant memory" },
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

// Shared "edit the catalog" entry points (Manage catalog / Add system), so every
// surface that links into catalog management (catalog browse page, dashboard)
// gates identically for global AND team-scoped managers.
export { useCatalogEntryActions } from "./hooks/useCatalogEntryActions";
export {
  catalogManageHref,
  resolveCatalogEntryActions,
  type CatalogEntryActions,
  type CatalogManageIntent,
} from "./catalog-entry-points.logic";

// Reusable "Preview as: <environment>" picker + its DOM-free helpers, so host
// plugins can let config authors preview `x-templatable` fields against a
// catalog environment's custom fields.
export { EnvironmentPreviewPicker } from "./components/EnvironmentPreviewPicker";
export {
  SystemPreviewPicker,
  type PreviewSystem,
} from "./components/SystemPreviewPicker";
export {
  toPreviewOptions,
  environmentToPreviewFields,
  findSelectedEnvironment,
  type EnvironmentPreviewOption,
} from "./components/environment-preview.logic";

// Shared editor for a stream's EXPLICIT links to catalog systems, embedded by
// the stream plugins (logstream / metricstream / tracestream) in their Settings
// tabs. Same-layer import: the stream frontends consume this catalog-centric
// picker directly.
export {
  StreamSystemLinksEditor,
  type StreamSystemLinksEditorProps,
  type StreamSystemSuggestions,
} from "./components/StreamSystemLinksEditor";

// Shared "Linked systems" SETTINGS card - owns the draft/dirty/save semantics
// once so the three stream Settings tabs cannot drift. The plugin supplies its
// gated `setSystemLinks` mutation via props.
export {
  StreamSystemLinksSettingsCard,
  type StreamSystemLinksSettingsCardProps,
} from "./components/StreamSystemLinksSettingsCard";

// Shared environment field of the log, metric and trace stream editors.
export {
  StreamEnvironmentField,
  type StreamEnvironmentFieldProps,
} from "./components/StreamEnvironmentField";

// Shared Environment column (+ filter, default all) of the three stream
// management lists.
export { useStreamEnvironmentColumn } from "./components/useStreamEnvironmentColumn";

// Shared presentational card listing a system's linked streams for one signal,
// used by each stream plugin's Signals-tab section on the system hub so the
// Logs/Metrics/Traces cards share identical chrome.
export {
  LinkedStreamsCard,
  type LinkedStreamsCardProps,
  type LinkedStreamItem,
} from "./components/LinkedStreamsCard";
