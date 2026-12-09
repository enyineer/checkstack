import type React from "react";
import type {
  AccessRule,
  PluginMetadata,
  ResourceType,
} from "@checkstack/common";
import {
  createSlot,
  createSlotExtension,
  type RpcApi,
} from "@checkstack/frontend-api";

/**
 * Props a status-page widget renderer receives. A renderer is a PURE, prop-only
 * component: it draws the already-resolved, field-allow-listed `data` DTO and
 * makes no data call of its own. `data` is `unknown` here (each widget type
 * defines its own DTO); the renderer narrows it (typically by parsing the
 * widget's DTO schema).
 */
export interface StatusWidgetRendererProps {
  data: unknown;
  label?: string;
}

/** Identifies which widget type a contributed renderer draws. */
export interface StatusWidgetRendererMetadata {
  /** The qualified widget-type id, e.g. `myplugin.latency` (matches the block type). */
  widgetTypeId: string;
  /**
   * Where the widget's CONTENT is managed, shown as a link on the widget's
   * block in the status-page builder (e.g. the announcements widget links to
   * the Announcements settings page). The owning plugin supplies it, so the
   * builder never needs to know the domain.
   */
  manageLink?: StatusWidgetManageLink;
}

/** A builder link to the page that manages a widget's content. */
export interface StatusWidgetManageLink {
  /** Sentence-case link text, e.g. "Manage announcements". */
  label: string;
  /** In-app path, e.g. `resolveRoute(announcementRoutes.routes.manage)`. */
  href: string;
}

/**
 * Frontend counterpart of the backend `statusWidgetTypeExtensionPoint`. A plugin
 * that contributes a widget TYPE on the backend contributes its RENDERER here so
 * its widget actually draws on a status page. The status-page frontend resolves
 * a block's renderer by `widgetTypeId`; built-in renderers are always present,
 * plugin-contributed ones are merged in from this slot.
 *
 * This is a slot (not a backend-style extension point) because that is the
 * idiomatic frontend mechanism: plugins declare it in their `extensions[]` and
 * it is collected through the plugin registry with no extra lifecycle.
 */
export const StatusWidgetRendererSlot = createSlot<
  StatusWidgetRendererProps,
  StatusWidgetRendererMetadata
>("statuspage.widgetRenderer");

/**
 * Declare a status-page widget renderer for one of your widget types. Pass the
 * LOCAL widget id (the same `id` you gave the backend `registerWidgetType`) plus
 * your plugin metadata; the qualified id (`${pluginId}.${id}`) is computed for
 * you, exactly like the backend registry — so the renderer always matches the
 * block type and there is no prefix to keep in sync by hand. Put the result in
 * your frontend plugin's `extensions: [...]`:
 *
 * ```tsx
 * import { pluginMetadata } from "@checkstack/myplugin-common";
 *
 * createFrontendPlugin({
 *   metadata: pluginMetadata,
 *   extensions: [
 *     defineStatusWidgetRenderer({
 *       pluginMetadata,
 *       id: "latency", // -> resolves "myplugin.latency"
 *       component: LatencyRenderer,
 *     }),
 *   ],
 * });
 * ```
 *
 * The component MUST be pure and prop-only (it only ever receives the resolved
 * DTO) — that is what keeps a third-party widget unable to leak data.
 */
export function defineStatusWidgetRenderer(input: {
  pluginMetadata: PluginMetadata;
  /** Local widget-type id, e.g. `latency` (qualified to `${pluginId}.latency`). */
  id: string;
  component: React.ComponentType<StatusWidgetRendererProps>;
  /** Optional builder link to where the widget's content is managed. */
  manageLink?: StatusWidgetManageLink;
}) {
  const widgetTypeId = `${input.pluginMetadata.pluginId}.${input.id}`;
  return createSlotExtension(StatusWidgetRendererSlot, {
    id: `${widgetTypeId}.renderer`,
    component: input.component,
    metadata: input.manageLink
      ? { widgetTypeId, manageLink: input.manageLink }
      : { widgetTypeId },
  });
}

/** A system the status-page builder can scope a block to. */
export interface StatusPageScopeSystem {
  id: string;
  name: string;
}

/** A group of systems the builder can scope a block to (expands to its systems). */
export interface StatusPageScopeGroup {
  id: string;
  name: string;
  systemIds: string[];
}

/** An environment the builder can limit a published page to. */
export interface StatusPageScopeEnvironment {
  id: string;
  name: string;
}

/**
 * The access rule and resource type that decide which of the offered systems a
 * caller may put on a page. Supplied by the owner of the systems so the
 * builder can filter its pickers without importing that domain.
 */
export interface StatusPageScopeSystemAccess {
  accessRule: AccessRule;
  objectType: ResourceType;
}

/**
 * Everything the status-page builder offers in its scope pickers (which systems
 * / groups a block covers, which environments a page publishes).
 */
export interface StatusPageScopeOptions {
  systems: StatusPageScopeSystem[];
  groups: StatusPageScopeGroup[];
  environments: StatusPageScopeEnvironment[];
  /**
   * How to tell which systems the caller may offer on a page (they must be able
   * to manage the system). Omitted when the contributor does not scope systems;
   * the builder then offers every system.
   */
  systemAccess?: StatusPageScopeSystemAccess;
}

/** Slot metadata: a loader for (part of) the builder's scope options. */
export interface StatusPageScopeSourceMetadata {
  /**
   * Loads the options this contributor owns, as the signed-in user (scope
   * `rpcApi` to your own plugin with `rpcApi.forPlugin(MyApi)`), so the builder
   * only offers what that user may read. Omitted lists contribute nothing.
   */
  loadScopeOptions: (ctx: {
    rpcApi: RpcApi;
  }) => Promise<Partial<StatusPageScopeOptions>>;
}

/**
 * Contribution point for the status-page builder's scope pickers. The status
 * page is a platform surface: it DEFINES this slot and stays ignorant of where
 * systems, groups and environments come from; the plugin that owns them (the
 * catalog) SUPPLIES a loader here. Contributions are concatenated in plugin
 * order. The extension's `component` is never rendered; pass
 * `component: () => null`.
 *
 * ```tsx
 * createSlotExtension(StatusPageScopeSourceSlot, {
 *   id: "catalog.status-page-scope-source",
 *   component: () => null,
 *   metadata: {
 *     loadScopeOptions: async ({ rpcApi }) => {
 *       const { systems } = await rpcApi.forPlugin(CatalogApi).listSystems({});
 *       return { systems: systems.map((s) => ({ id: s.id, name: s.name })) };
 *     },
 *   },
 * });
 * ```
 */
export const StatusPageScopeSourceSlot = createSlot<
  undefined,
  StatusPageScopeSourceMetadata
>("statuspage.builder.scope-source");
