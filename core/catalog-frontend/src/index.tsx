import { AutomationOptionsResolverSlot } from "@checkstack/automation-common";
import { buildCatalogAutomationResolvers } from "./automation-options-resolvers";
import {
  createFrontendPlugin,
  createSlotExtension,
  TopBarScopeSlot,
} from "@checkstack/frontend-api";
import {
  catalogRoutes,
  pluginMetadata,
  catalogAccess,
  catalogResourceTypes,
  CatalogSystemActionsSlot,
  CatalogSystemBulkActionsSlot,
  SystemMetaSlot,
} from "@checkstack/catalog-common";
import { StatusPageScopeSourceSlot } from "@checkstack/status-page-common";
import { loadSystemMemoryButton } from "@checkstack/ai-frontend";
import { loadCatalogStatusPageScope } from "./status-page-scope-source";
import { BulkScopeToTeamSystems } from "./components/BulkScopeToTeamSystems";
import { ScopeSystemToTeamAction } from "./components/ScopeSystemToTeamAction";
import { SystemAccessMeta } from "./components/SystemAccessMeta";

import { Server, FolderTree } from "lucide-react";
import { registerSubjectKind } from "@checkstack/notification-frontend";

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

export const catalogPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  // No APIs needed - components use usePluginClient() directly
  apis: [],
  routes: [
    {
      route: catalogRoutes.routes.home,
      load: () =>
        import("./components/CatalogPage").then((m) => ({
          default: m.CatalogPage,
        })),
      title: "Catalog",
      nav: {
        icon: Server,
        // Visible to anyone who can view systems in the catalog.
        accessRule: catalogAccess.system.read,
      },
    },
    {
      route: catalogRoutes.routes.config,
      load: () =>
        import("./components/CatalogConfigPage").then((m) => ({
          default: m.CatalogConfigPage,
        })),
      accessRule: catalogAccess.system.manage,
      // Team-scoped: managing any system unlocks the catalog management surface
      // (they can edit their systems even without the global manage rule).
      manageCapability: { objectType: catalogResourceTypes.system },
    },
    {
      route: catalogRoutes.routes.systemDetail,
      load: () =>
        import("./components/SystemDetailPage").then((m) => ({
          default: m.SystemDetailPage,
        })),
      // Starrable; visits land in Recent (label follows renames).
      recent: { resourceType: catalogResourceTypes.system, idParam: "systemId" },
    },
  ],
  extensions: [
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
    createSlotExtension(CatalogSystemBulkActionsSlot, {
      id: "catalog.system-bulk-scope-to-team",
      component: BulkScopeToTeamSystems,
    }),
    createSlotExtension(CatalogSystemActionsSlot, {
      id: "catalog.system-scope-to-team",
      component: ScopeSystemToTeamAction,
    }),
    createSlotExtension(SystemMetaSlot, {
      id: "catalog.system-access-meta",
      component: SystemAccessMeta,
    }),
    // Permission-gated "Assistant Memories" button (hidden without
    // ai.memory.read), code-split by the AI plugin's loader.
    createSlotExtension(SystemMetaSlot, {
      id: "catalog.system-meta.ai-memories",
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

// Shared presentational card listing a system's linked streams for one signal,
// used by each stream plugin's `SystemDetailsSlot` filler so the Logs/Metrics/
// Traces cards on a system detail page share identical chrome.
export {
  LinkedStreamsCard,
  type LinkedStreamsCardProps,
  type LinkedStreamItem,
} from "./components/LinkedStreamsCard";
