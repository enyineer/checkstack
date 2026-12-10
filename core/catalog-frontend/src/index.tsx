import {
  AutomationEntityLinkSlot,
  AutomationOptionsResolverSlot,
} from "@checkstack/automation-common";
import { buildCatalogAutomationResolvers } from "./automation-options-resolvers";
import { buildCatalogEntityLinkResolvers } from "./automation-entity-links";
import {
  createFrontendPlugin,
  extensionScope,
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

import { Server, FolderTree } from "lucide-react";
import { SubjectKindSlot } from "@checkstack/notification-frontend";
import {
  FIRST_STEPS_CHAPTER_ID,
} from "@checkstack/tips-common";
import { useHasSystem } from "./first-steps-done";
import { catalogTourContribution } from "@checkstack/catalog-common";

const ext = extensionScope(pluginMetadata);

const loadSystemHub = () =>
  import("./components/system-hub/SystemHubPage").then((m) => ({
    default: m.SystemHubPage,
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
      // Visible to anyone who can view systems in the catalog.
      gate: { anyRule: [catalogAccess.system.read] },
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
      route: catalogRoutes.routes.systemDetail,
      load: loadSystemHub,
      // Open to everyone (as before): the hub's own procedures gate the data
      // per system (`system.read`, anonymous holds it by default).
      gate: { public: true },
      // Starrable; visits land in Recent (label follows renames).
      recent: { resourceType: catalogResourceTypes.system, idParam: "systemId" },
    },
    {
      route: catalogRoutes.routes.systemTab,
      load: loadSystemHub,
      gate: { public: true },
      recent: { resourceType: catalogResourceTypes.system, idParam: "systemId" },
    },
  ],
  // Query-aware redirects: the old management page (`?tab=` / `?action=`)
  // and the old per-system incident / maintenance history pages.
  redirects: [...catalogLegacyRedirects],
  tour: {
    contribution: catalogTourContribution,
    stepDone: { [`${FIRST_STEPS_CHAPTER_ID}/add-system`]: useHasSystem },
  },
  extensions: [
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
    }),
    ext.metadata(AutomationOptionsResolverSlot, {
      id: "automation-options-resolvers",
      metadata: { buildResolvers: buildCatalogAutomationResolvers },
    }),
    // Automation pages show system ids (artifact keys) as named system links.
    ext.metadata(AutomationEntityLinkSlot, {
      id: "automation-entity-links",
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
    }),
    // Notification platform: one shared subscription-status query for the whole
    // browse tree (removes the per-bell N+1). Catalog supplies its own targets.
    ext.slot(CatalogBrowseDataBoundarySlot, {
      id: "browse-subscription-status",
      component: BrowseSubscriptionStatusFiller,
    }),
    ext.slot(CatalogSystemBulkActionsSlot, {
      id: "system-bulk-scope-to-team",
      component: BulkScopeToTeamSystems,
    }),
    ext.slot(CatalogSystemActionsSlot, {
      id: "system-scope-to-team",
      component: ScopeSystemToTeamAction,
    }),
    // The "Signals" tab is a container: the stream plugins (logs, metrics,
    // traces) each add a section; the tab shows when any of them has content.
    ext.metadata(SystemTabsSlot, {
      id: "system-tab.signals",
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
    ext.slot(SystemSettingsSectionsSlot, {
      id: "system-settings.ai-memories",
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

