import type { ComponentType, ReactNode } from "react";
import {
  fillRoutePath,
  isNodePlacement,
  routeFullPath,
  type AccessRule,
  type IaNodeId,
  type IaPlacement,
} from "@checkstack/common";
import type {
  FrontendPlugin,
  Extension,
  ManageCapability,
  NavPresentation,
  NavVisibilityContext,
  PluginRoute,
} from "./plugin";
import { buildIaTree, type IaTree } from "./ia-tree";
import { buildRedirectRules, type RedirectRule } from "./legacy-redirects";
import { normalizePattern } from "./route-match";
import { legacyNavGroupToIaNode } from "./nav-groups";
import {
  setSettingsRegistrySource,
  type RegisteredSettings,
} from "./settings";

/** Lazy page loader, as declared on a {@link PluginRoute}. */
type RouteLoader = () => Promise<{ default: ComponentType }>;

/**
 * Listener function for registry changes
 */
type RegistryListener = () => void;

/**
 * Effective sidebar entry of a LISTED route: placement from the IA, gates and
 * icon from the route's `nav` presentation (falling back to the route's own
 * gates).
 */
export interface ResolvedNavEntry {
  /** The IA node the entry sits under (`ia.parent`). */
  group: IaNodeId;
  /** From `ia.label`. */
  label: string;
  /** From `ia.order` (default 0). */
  order: number;
  icon?: ComponentType<{ className?: string }>;
  /** Effective rule gating visibility (nav override, else the route's own). */
  accessRule?: AccessRule;
  /** Effective team-capability gate (nav override, else the route's own). */
  manageCapability?: ManageCapability;
  isVisible?: (context: NavVisibilityContext) => boolean;
}

/** A registered route as the shell renders it. */
export interface AppRoute {
  /** Route id (`<pluginId>.<name>`). */
  id: string;
  /** Absolute canonical path (same as `fullPath`). */
  path: string;
  fullPath: string;
  pluginId: string;
  /** Exactly one of `load` (lazy) / `element` (eager) is set. */
  load?: RouteLoader;
  element?: ReactNode;
  title?: string;
  /**
   * The FULL access rule (not just its id) so the route guard can qualify it
   * (`{pluginId}.{id}`) against the user's granted ids AND apply manage->read
   * escalation. A bare id string could do neither.
   */
  accessRule?: AccessRule;
  manageCapability?: ManageCapability;
  chrome: "app" | "minimal" | "none";
  /** True for `chrome: "none"` (public/standalone surfaces). */
  standalone: boolean;
  /** Effective IA placement (with the deprecated `nav.group` fallback applied). */
  ia?: IaPlacement;
  legacy?: readonly string[];
  /** Effective scope controls (defaults applied: environment on, time off). */
  scope: { environment: boolean; time: boolean };
  /** Supports `?kiosk` wall mode. */
  kiosk: boolean;
  recent?: PluginRoute["recent"];
  /** Set only for LISTED routes (`ia.parent` and `ia.listed !== false`). */
  nav?: ResolvedNavEntry;
}

/** Thrown when a plugin's routes collide with already-registered ones. */
export class RouteConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RouteConflictError";
  }
}

/** Legacy (pre-IA) nav shape: `group`/`label`/`order` were removed. */
function legacyNavFields(
  nav: NavPresentation | undefined,
): { group?: string; label?: string; order?: number } {
  if (nav === undefined) return {};
  const raw = nav as Record<string, unknown>;
  return {
    group: typeof raw.group === "string" ? raw.group : undefined,
    label: typeof raw.label === "string" ? raw.label : undefined,
    order: typeof raw.order === "number" ? raw.order : undefined,
  };
}

const warnedLegacyNav = new Set<string>();

/**
 * The route's IA placement. A route without `ia` that still declares the
 * removed `nav.group` (a third-party plugin built against the old API) is
 * mapped to the matching IA node for one minor release, with a warning.
 */
function effectiveIa(route: PluginRoute): IaPlacement | undefined {
  if (route.route.ia !== undefined) return route.route.ia;
  const legacy = legacyNavFields(route.nav);
  if (legacy.group === undefined) return undefined;
  if (!warnedLegacyNav.has(route.route.id)) {
    warnedLegacyNav.add(route.route.id);
    console.warn(
      `⚠️ Route "${route.route.id}" uses the removed nav.group; declare RouteSpec.ia in its *-common routes instead.`,
    );
  }
  return {
    parent: legacyNavGroupToIaNode(legacy.group),
    label: legacy.label ?? route.title ?? route.route.id,
    order: legacy.order ?? 0,
  };
}

/** Resolve a route registration into the shape the shell renders. */
export function resolveAppRoute(route: PluginRoute): AppRoute {
  const fullPath = routeFullPath(route.route);
  const ia = effectiveIa(route);
  const chrome =
    route.chrome ?? (route.standalone === true ? "none" : "app");
  const listedIn = isNodePlacement(ia) && ia.listed !== false ? ia : undefined;
  return {
    id: route.route.id,
    path: fullPath,
    fullPath,
    pluginId: route.route.pluginId,
    load: route.load,
    element: route.element,
    title: route.title,
    accessRule: route.accessRule,
    manageCapability: route.manageCapability,
    chrome,
    standalone: chrome === "none",
    ia,
    legacy: route.route.legacy,
    scope: {
      environment: route.scope?.environment ?? true,
      time: route.scope?.time ?? false,
    },
    kiosk: route.kiosk === true,
    recent: route.recent,
    nav: listedIn
      ? {
          group: listedIn.parent,
          label: listedIn.label,
          order: listedIn.order ?? 0,
          icon: route.nav?.icon,
          accessRule: route.nav?.accessRule ?? route.accessRule,
          manageCapability:
            route.nav?.manageCapability ?? route.manageCapability,
          isVisible: route.nav?.isVisible,
        }
      : undefined,
  };
}

/**
 * Every way a plugin's routes could collide with the registered ones: two
 * routes at the same canonical path, a legacy path equal to a canonical path
 * (the redirect would shadow a live page, or vice versa), or one legacy path
 * claimed twice. Paths compare by shape (`/a/:x` equals `/a/:y`).
 */
export interface RouteConflict {
  kind: "duplicate-path" | "legacy-shadows-canonical" | "duplicate-legacy";
  routeId: string;
  message: string;
}

export function findRouteConflicts({
  existing,
  incoming,
}: {
  existing: readonly AppRoute[];
  incoming: readonly AppRoute[];
}): RouteConflict[] {
  const conflicts: RouteConflict[] = [];
  const canonical = new Map<string, string>();
  const legacy = new Map<string, string>();
  const claim = ({
    map,
    key,
    owner,
    describe,
  }: {
    map: Map<string, string>;
    key: string;
    owner: string;
    describe: (other: string) => RouteConflict;
  }) => {
    const other = map.get(key);
    if (other === undefined) map.set(key, owner);
    else conflicts.push(describe(other));
  };
  for (const route of [...existing, ...incoming]) {
    claim({
      map: canonical,
      key: normalizePattern(route.fullPath),
      owner: route.id,
      describe: (other) => ({
        kind: "duplicate-path",
        routeId: route.id,
        message: `"${route.id}" and "${other}" both resolve to "${route.fullPath}"`,
      }),
    });
  }
  for (const route of [...existing, ...incoming]) {
    for (const old of route.legacy ?? []) {
      const key = normalizePattern(old);
      const shadowed = canonical.get(key);
      if (shadowed !== undefined) {
        conflicts.push({
          kind: "legacy-shadows-canonical",
          routeId: route.id,
          message: `legacy path "${old}" of "${route.id}" equals the canonical path of "${shadowed}"`,
        });
        continue;
      }
      claim({
        map: legacy,
        key,
        owner: route.id,
        describe: (other) => ({
          kind: "duplicate-legacy",
          routeId: route.id,
          message: `legacy path "${old}" is claimed by "${route.id}" and "${other}"`,
        }),
      });
    }
  }
  return conflicts;
}

class PluginRegistry {
  private plugins: FrontendPlugin[] = [];
  // Immutable snapshot of `plugins`, rebuilt on every change. `getPlugins()`
  // returns this so callers (and `useSyncExternalStore`) get a referentially
  // stable value between changes and a NEW reference when the set changes —
  // `plugins` itself is mutated in place, so its reference never changes.
  private pluginsSnapshot: readonly FrontendPlugin[] = [];
  private extensions = new Map<string, Extension[]>();
  private routeMap = new Map<string, AppRoute>();

  /**
   * Version counter that increments on every registry change.
   * Used by React components to trigger re-renders when plugins are added/removed.
   */
  private version = 0;
  private listeners: Set<RegistryListener> = new Set();

  // Per-version memos (rebuilt lazily after a change).
  private routesMemo: { version: number; value: AppRoute[] } | undefined;
  private treeMemo: { version: number; value: IaTree } | undefined;
  private redirectsMemo: { version: number; value: RedirectRule[] } | undefined;
  private settingsMemo: { version: number; value: RegisteredSettings } | undefined;

  /**
   * Validate a plugin's routes against the registered ones. Throws BEFORE any
   * state is mutated, so a conflicting plugin is rejected as a whole.
   */
  /**
   * A plugin registers only ITS OWN settings pages and contributions, and a
   * page id is unique across plugins.
   */
  private validateSettings(plugin: FrontendPlugin): void {
    const pluginId = plugin.metadata.pluginId;
    const taken = new Set(
      this.getSettings().pages.map((page) => page.descriptor.id),
    );
    for (const { descriptor } of plugin.settings?.pages ?? []) {
      if (descriptor.pluginId !== pluginId) {
        throw new Error(
          `Plugin "${pluginId}" may not register the settings page "${descriptor.id}" owned by "${descriptor.pluginId}".`,
        );
      }
      if (taken.has(descriptor.id)) {
        throw new Error(
          `Settings page id "${descriptor.id}" is registered twice (plugin "${pluginId}").`,
        );
      }
      taken.add(descriptor.id);
    }
    for (const { contribution } of plugin.settings?.sections ?? []) {
      if (contribution.pluginId !== pluginId) {
        throw new Error(
          `Plugin "${pluginId}" may not register the settings section "${contribution.pageId}/${contribution.section.id}" contributed by "${contribution.pluginId}".`,
        );
      }
    }
  }

  private validateRoutes(plugin: FrontendPlugin): AppRoute[] {
    const pluginId = plugin.metadata.pluginId;
    const incoming: AppRoute[] = [];
    for (const route of plugin.routes ?? []) {
      // Validate that route's pluginId matches the frontend plugin
      if (route.route.pluginId !== pluginId) {
        console.error(
          `❌ Route pluginId mismatch: route "${route.route.id}" has pluginId "${route.route.pluginId}" ` +
            `but plugin is "${pluginId}"`,
        );
        throw new Error(
          `Route pluginId "${route.route.pluginId}" doesn't match plugin "${pluginId}"`,
        );
      }
      incoming.push(resolveAppRoute(route));
    }
    const conflicts = findRouteConflicts({
      existing: [...this.routeMap.values()],
      incoming,
    });
    if (conflicts.length > 0) {
      const lines = conflicts.map((c) => `${c.kind}: ${c.message}`);
      console.error(
        `❌ Plugin "${pluginId}" has conflicting routes:\n  ${lines.join("\n  ")}`,
      );
      throw new RouteConflictError(
        `Plugin "${pluginId}" has conflicting routes: ${lines.join("; ")}`,
      );
    }
    return incoming;
  }

  register(plugin: FrontendPlugin) {
    const pluginId = plugin.metadata.pluginId;

    // Avoid duplicate registration
    if (this.plugins.some((p) => p.metadata.pluginId === pluginId)) {
      console.warn(`⚠️ Plugin ${pluginId} already registered`);
      return;
    }

    const routes = this.validateRoutes(plugin);
    this.validateSettings(plugin);

    console.log(`🔌 Registering frontend plugin: ${pluginId}`);
    this.plugins.push(plugin);

    if (plugin.extensions) {
      for (const extension of plugin.extensions) {
        // Replace, never mutate: consumers memoize on the array identity
        // (`useSlotExtensions` + `useMemo`), so an in-place push would leave
        // them on a stale list when plugins register in a different order.
        this.extensions.set(extension.slot.id, [
          ...(this.extensions.get(extension.slot.id) ?? []),
          extension,
        ]);
      }
    }

    for (const route of routes) this.routeMap.set(route.id, route);
    this.incrementVersion();
  }

  /**
   * Unregister a plugin by ID.
   * Removes the plugin and all its extensions from the registry.
   */
  unregister(pluginId: string): boolean {
    const pluginIndex = this.plugins.findIndex(
      (p) => p.metadata.pluginId === pluginId,
    );
    if (pluginIndex === -1) {
      console.warn(`⚠️ Plugin ${pluginId} not found for unregistration`);
      return false;
    }

    const plugin = this.plugins[pluginIndex];
    console.log(`🔌 Unregistering frontend plugin: ${pluginId}`);

    // Remove plugin from list
    this.plugins.splice(pluginIndex, 1);

    // Remove extensions
    if (plugin.extensions) {
      for (const extension of plugin.extensions) {
        const slotExtensions = this.extensions.get(extension.slot.id);
        if (slotExtensions) {
          this.extensions.set(
            extension.slot.id,
            slotExtensions.filter((e) => e.id !== extension.id),
          );
        }
      }
    }

    for (const route of plugin.routes ?? []) {
      this.routeMap.delete(route.route.id);
    }
    this.incrementVersion();
    return true;
  }

  /**
   * Check if a plugin is registered.
   */
  hasPlugin(pluginId: string): boolean {
    return this.plugins.some((p) => p.metadata.pluginId === pluginId);
  }

  getPlugins(): readonly FrontendPlugin[] {
    return this.pluginsSnapshot;
  }

  getExtensions(slotId: string): Extension[] {
    return this.extensions.get(slotId) || [];
  }

  /**
   * Get all routes for rendering in the router. The array is memoized per
   * registry version, so it is referentially stable between changes.
   */
  getAllRoutes(): AppRoute[] {
    if (this.routesMemo?.version !== this.version) {
      this.routesMemo = {
        version: this.version,
        value: this.plugins.flatMap((plugin) =>
          (plugin.routes ?? []).map((route) => resolveAppRoute(route)),
        ),
      };
    }
    return this.routesMemo.value;
  }

  /** The IA tree of every registered route, memoized per registry version. */
  getIaTree(): IaTree {
    if (this.treeMemo?.version !== this.version) {
      this.treeMemo = {
        version: this.version,
        value: buildIaTree({
          routes: this.getAllRoutes().map((route) => ({
            id: route.id,
            path: route.fullPath,
            ia: route.ia,
          })),
        }),
      };
    }
    return this.treeMemo.value;
  }

  /**
   * Redirect rules for every old URL: each route's `legacy` paths plus every
   * plugin's `redirects`. Memoized per registry version.
   */
  getRedirects(): RedirectRule[] {
    if (this.redirectsMemo?.version !== this.version) {
      this.redirectsMemo = {
        version: this.version,
        value: buildRedirectRules({
          routes: this.getAllRoutes().map((route) => ({
            id: route.id,
            pluginId: route.pluginId,
            path: route.fullPath,
            legacy: route.legacy,
          })),
          pluginRedirects: this.plugins.flatMap((plugin) =>
            (plugin.redirects ?? []).map((redirect) => ({
              pluginId: plugin.metadata.pluginId,
              redirect,
            })),
          ),
        }),
      };
    }
    return this.redirectsMemo.value;
  }

  /**
   * Every settings page and contributed section registered through
   * `FrontendPlugin.settings`, memoized per registry version (a stable
   * snapshot for `useSyncExternalStore`).
   */
  getSettings(): RegisteredSettings {
    if (this.settingsMemo?.version !== this.version) {
      this.settingsMemo = {
        version: this.version,
        value: {
          pages: this.plugins.flatMap((plugin) => plugin.settings?.pages ?? []),
          sections: this.plugins.flatMap(
            (plugin) => plugin.settings?.sections ?? [],
          ),
        },
      };
    }
    return this.settingsMemo.value;
  }

  /**
   * Resolve a route by its ID to get the full (mounted) path.
   *
   * @param routeId - Route ID in format "{pluginId}.{routeName}"
   * @param params - Optional path parameters to substitute
   * @returns The resolved full path, or undefined if not found
   */
  resolveRoute(
    routeId: string,
    params?: Record<string, string>,
  ): string | undefined {
    const route = this.routeMap.get(routeId);
    if (!route) {
      console.warn(`⚠️ Route "${routeId}" not found in registry`);
      return undefined;
    }
    return fillRoutePath({ path: route.fullPath, params });
  }

  /**
   * Get the current version number.
   * Increments on every register/unregister.
   */
  getVersion(): number {
    return this.version;
  }

  /**
   * Subscribe to registry changes.
   * Returns an unsubscribe function.
   */
  subscribe(listener: RegistryListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private incrementVersion() {
    this.version++;
    // Rebuild the immutable snapshot so external subscribers see a new
    // reference (required for useSyncExternalStore / useMemo to recompute).
    this.pluginsSnapshot = [...this.plugins];
    for (const listener of this.listeners) {
      listener();
    }
  }

  reset() {
    this.plugins = [];
    this.extensions.clear();
    this.routeMap.clear();
    this.incrementVersion();
  }
}

export const pluginRegistry = new PluginRegistry();

setSettingsRegistrySource({
  subscribe: (listener) => pluginRegistry.subscribe(listener),
  getSettings: () => pluginRegistry.getSettings(),
});
