import { sharedState } from "@checkstack/common";
import type { ComponentType, ReactNode } from "react";
import {
  fillRoutePath,
  type Gate,
  type IaNodeId,
  type IaPlacement,
  type LucideIconName,
  type PluginErrorCode,
  type Text,
} from "@checkstack/common";
import {
  PluginRuleError,
  isNodePlacement,
  isReservedMountPath,
  pluginError,
  routeFullPath,
} from "@checkstack/common/host";
import type { FrontendPlugin, Extension, PluginRoute } from "./plugin";
import { resolvePluginRoutes } from "./resolve-plugin-routes";
import { buildIaTree, type IaTree } from "./ia-tree";
import { buildRedirectRules, type RedirectRule } from "./legacy-redirects";
import { normalizePattern } from "./route-match";
import { registerMentionRoutes, unregisterMentionRoutes } from "./mentions";
import {
  assertDisplayNameNamespaceFree,
  registerDisplayNameNamespace,
  unregisterDisplayNameNamespace,
} from "./display-names";
import { assertApisProvidable } from "./api-resolver";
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
 * Effective sidebar entry of a LISTED route: placement and icon from the IA
 * (`route.ia`), visibility from the route's own gate (one gate, so the entry
 * and the page can never disagree).
 */
export interface ResolvedNavEntry {
  /** The IA node the entry sits under (`ia.parent`). */
  group: IaNodeId;
  /** From `ia.label`. */
  label: Text;
  /** From `ia.order` (default 0). */
  order: number;
  /** From `ia.icon`. */
  icon: LucideIconName;
  /** From `ia.description`: one line for the area's landing card. */
  description?: Text;
  /** The route's gate. */
  gate: Gate;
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
  /** Who may reach the route (guard, sidebar entry and palette share it). */
  gate: Gate;
  chrome: "app" | "minimal" | "none";
  /** Effective IA placement . */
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
export class RouteConflictError extends PluginRuleError {
  constructor({ message }: { message: string }) {
    super({ code: "CSP605", message });
    this.name = "RouteConflictError";
  }
}

/** The route's IA placement (declared on its `RouteSpec` in `*-common`). */
function effectiveIa(route: PluginRoute): IaPlacement | undefined {
  return route.route.ia;
}

/** Resolve a route registration into the shape the shell renders. */
export function resolveAppRoute(route: PluginRoute): AppRoute {
  const fullPath = routeFullPath(route.route);
  const ia = effectiveIa(route);
  const chrome = route.chrome ?? "app";
  const listedIn = isNodePlacement(ia) && ia.listed !== false ? ia : undefined;
  return {
    id: route.route.id,
    path: fullPath,
    fullPath,
    pluginId: route.route.pluginId,
    load: route.load,
    element: route.element,
    gate: route.gate,
    chrome,
    ia,
    legacy: route.route.legacy,
    scope: {
      environment: route.scope?.environment ?? false,
      time: route.scope?.time ?? false,
    },
    kiosk: route.kiosk === true,
    recent: route.recent,
    nav: listedIn
      ? {
          group: listedIn.parent,
          label: listedIn.label,
          order: listedIn.order ?? 0,
          icon: listedIn.icon,
          ...(listedIn.description === undefined ? {} : { description: listedIn.description }),
          gate: route.gate,
        }
      : undefined,
  };
}

/**
 * Every way a plugin's routes could collide with the registered ones: two
 * routes at the same canonical path, a legacy path equal to a canonical path
 * (the redirect would shadow a live page, or vice versa), or one legacy path
 * claimed twice. Paths compare by shape (`/a/:x` equals `/a/:y`).
 *
 * The `:section` route of a settings page is no live page for every name: the
 * settings shell passes a name that is no section on to the redirects. So an
 * item that used to live at `/settings/secrets/:name` may keep that address as
 * a legacy path.
 */
export interface RouteConflict {
  kind: "duplicate-path" | "legacy-shadows-canonical" | "duplicate-legacy";
  routeId: string;
  message: string;
}

const SETTINGS_SECTION_ROUTE = /^\/settings\/[^/:]+\/:section$/;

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
  const sectionRoutes = new Set(
    [...existing, ...incoming]
      .filter(({ fullPath }) => SETTINGS_SECTION_ROUTE.test(fullPath))
      .map((route) => route.id),
  );
  for (const route of [...existing, ...incoming]) {
    for (const old of route.legacy ?? []) {
      const key = normalizePattern(old);
      const shadowed = canonical.get(key);
      if (shadowed !== undefined && !sectionRoutes.has(shadowed)) {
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

/** Thrown when a plugin's extensions or identity collide with registered ones. */
export class ExtensionConflictError extends PluginRuleError {
  constructor(args: { code: PluginErrorCode; message: string }) {
    super(args);
    this.name = "ExtensionConflictError";
  }
}

/** The plugin that contributed each registered extension. */
const extensionOwners = sharedState({
  key: "frontend-api.extensionOwners",
  create: () => new WeakMap<Extension, string>(),
});

/**
 * Id of the plugin that registered `extension`, or `undefined` for an
 * extension that is not (or no longer) registered.
 */
export function getExtensionOwner({
  extension,
}: {
  extension: Extension;
}): string | undefined {
  return extensionOwners.get(extension);
}

/**
 * The deterministic order of a slot's fillers: `metadata.order` ascending
 * (default 0), then plugin id, then extension id. It never depends on which
 * plugin finished loading first.
 */
export function compareSlotExtensions({
  a,
  b,
  ownerOf,
}: {
  a: Extension;
  b: Extension;
  ownerOf: (extension: Extension) => string | undefined;
}): number {
  const orderOf = (extension: Extension): number =>
    (extension.metadata as { order?: number } | undefined)?.order ?? 0;
  const byOrder = orderOf(a) - orderOf(b);
  if (byOrder !== 0) return byOrder;
  const ownerA = ownerOf(a) ?? "";
  const ownerB = ownerOf(b) ?? "";
  if (ownerA !== ownerB) return ownerA < ownerB ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

/**
 * Whether the plugin is bundled with the host. The host marks a plugin it
 * loads as a runtime remote with `metadata.firstParty === false`; everything
 * else (bundled plugins, unit tests) is first-party.
 */
function isFirstPartyPlugin(plugin: FrontendPlugin): boolean {
  return plugin.metadata.firstParty !== false;
}

class PluginRegistry {
  private plugins: FrontendPlugin[] = [];
  // Immutable snapshot of `plugins`, rebuilt on every change. `getPlugins()`
  // returns this so callers (and `useSyncExternalStore`) get a referentially
  // stable value between changes and a NEW reference when the set changes —
  // `plugins` itself is mutated in place, so its reference never changes.
  private pluginsSnapshot: readonly FrontendPlugin[] = [];
  private extensions = new Map<string, Extension[]>();

  /**
   * Version counter that increments on every registry change.
   * Used by React components to trigger re-renders when plugins are added/removed.
   */
  private version = 0;
  private loading = false;
  private listeners: Set<RegistryListener> = new Set();

  // Per-version memos (rebuilt lazily after a change).
  private routesMemo: { version: number; value: AppRoute[] } | undefined;
  private routeIndexMemo:
    | { version: number; value: ReadonlyMap<string, AppRoute> }
    | undefined;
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
    const taken = new Map(
      this.getSettings().pages.map((page) => [
        page.descriptor.id,
        page.descriptor.pluginId,
      ]),
    );
    for (const { descriptor } of plugin.settings?.pages ?? []) {
      if (descriptor.pluginId !== pluginId) {
        throw pluginError({ code: "CSP603", message: `Plugin "${pluginId}" may not register the settings page "${descriptor.id}" owned by "${descriptor.pluginId}".` });
      }
      // A settings page id is a GLOBAL url segment (`/settings/<id>`), so a
      // plugin loaded at runtime namespaces it: `<pluginId>` or `<pluginId>-*`.
      // Otherwise it would collide the day the platform adds a page with that
      // name, and the loser (the runtime plugin) would fail to load.
      if (
        !isFirstPartyPlugin(plugin) &&
        descriptor.id !== pluginId &&
        !descriptor.id.startsWith(`${pluginId}-`)
      ) {
        throw pluginError({ code: "CSP603", message: `Settings page id "${descriptor.id}" of plugin "${pluginId}" must be "${pluginId}" or start with "${pluginId}-": settings page ids are shared url segments.` });
      }
      const owner = taken.get(descriptor.id);
      if (owner !== undefined) {
        throw pluginError({ code: "CSP603", message: `Settings page id "${descriptor.id}" is registered by both plugin "${owner}" and plugin "${pluginId}".` });
      }
      taken.set(descriptor.id, pluginId);
    }
    for (const { contribution } of plugin.settings?.sections ?? []) {
      if (contribution.pluginId !== pluginId) {
        throw pluginError({ code: "CSP603", message: `Plugin "${pluginId}" may not register the settings section "${contribution.pageId}/${contribution.section.id}" contributed by "${contribution.pluginId}".` });
      }
    }
  }

  private validateRoutes(plugin: FrontendPlugin): AppRoute[] {
    const pluginId = plugin.metadata.pluginId;
    const incoming: AppRoute[] = [];
    const routes = resolvePluginRoutes({
      plugin,
      plugins: [...this.plugins, plugin],
    });
    for (const route of routes) {
      // Validate that route's pluginId matches the frontend plugin
      if (route.route.pluginId !== pluginId) {
        console.error(
          `❌ Route pluginId mismatch: route "${route.route.id}" has pluginId "${route.route.pluginId}" ` +
            `but plugin is "${pluginId}"`,
        );
        throw pluginError({ code: "CSP609", message: `Route pluginId "${route.route.pluginId}" doesn't match plugin "${pluginId}"` });
      }
      // A reserved noun (`/systems`, `/settings`, ...) belongs to the platform:
      // only a plugin bundled with the host may mount routes there.
      // The one exception is the routes SYNTHESIZED from the plugin's own
      // settings pages (`/settings/<pageId>`), whose ids are namespaced by
      // `validateSettings`.
      const fullPath = routeFullPath(route.route);
      const ownSettingsPage = (plugin.settings?.pages ?? []).some(
        ({ descriptor }) =>
          fullPath === `/settings/${descriptor.id}` ||
          fullPath.startsWith(`/settings/${descriptor.id}/`),
      );
      if (
        !isFirstPartyPlugin(plugin) &&
        !ownSettingsPage &&
        isReservedMountPath({ path: fullPath })
      ) {
        throw pluginError({ code: "CSP605", message: `Plugin "${pluginId}" cannot register route "${route.route.id}" at "${routeFullPath(route.route)}": that URL belongs to a reserved platform noun. Plugins loaded at runtime live under "/${pluginId}".` });
      }
      incoming.push(resolveAppRoute(route));
    }
    const conflicts = findRouteConflicts({
      existing: this.getAllRoutes(),
      incoming,
    });
    if (conflicts.length > 0) {
      const lines = conflicts.map((c) => `${c.kind}: ${c.message}`);
      console.error(
        `❌ Plugin "${pluginId}" has conflicting routes:\n  ${lines.join("\n  ")}`,
      );
      throw new RouteConflictError({ message: `Plugin "${pluginId}" has conflicting routes: ${lines.join("; ")}` });
    }
    return incoming;
  }

  /**
   * Validate a plugin's extensions against the registered ones: an id is
   * unique per slot (two plugins, or one plugin twice, may not claim the same
   * `slot id + extension id`), and an extension of a plugin loaded at runtime
   * carries its plugin id as prefix. Throws BEFORE any state is mutated.
   */
  private validateExtensions(plugin: FrontendPlugin): void {
    const pluginId = plugin.metadata.pluginId;
    const claimed = new Map<string, string>();
    for (const extension of plugin.extensions ?? []) {
      const key = `${extension.slot.id}\u0000${extension.id}`;
      const registeredBy = this.extensions
        .get(extension.slot.id)
        ?.find((existing) => existing.id === extension.id);
      const other =
        claimed.get(key) ??
        (registeredBy ? extensionOwners.get(registeredBy) : undefined);
      if (other !== undefined) {
        throw new ExtensionConflictError({
          code: "CSP602",
          message: `Extension "${extension.id}" of slot "${extension.slot.id}" is claimed by both plugin "${other}" and plugin "${pluginId}".`,
        });
      }
      claimed.set(key, pluginId);
      if (
        !isFirstPartyPlugin(plugin) &&
        !extension.id.startsWith(`${pluginId}.`)
      ) {
        throw new ExtensionConflictError({
          code: "CSP601",
          message: `Extension id "${extension.id}" (slot "${extension.slot.id}") of plugin "${pluginId}" must start with "${pluginId}.": ids of a plugin loaded at runtime are namespaced by the plugin id.`,
        });
      }
    }
  }

  /**
   * A mention type belongs to ONE plugin (the one that owns the record type),
   * and a plugin loaded at runtime namespaces its types with its plugin id.
   */
  private validateMentions(plugin: FrontendPlugin): void {
    const pluginId = plugin.metadata.pluginId;
    const owners = new Map<string, string>();
    for (const other of this.plugins) {
      for (const mention of other.mentions ?? []) {
        owners.set(mention.type, other.metadata.pluginId);
      }
    }
    for (const mention of plugin.mentions ?? []) {
      const owner = owners.get(mention.type);
      if (owner !== undefined) {
        throw new ExtensionConflictError({
          code: "CSP607",
          message: `Mention type "${mention.type}" is declared by both plugin "${owner}" and plugin "${pluginId}".`,
        });
      }
      owners.set(mention.type, pluginId);
      if (!isFirstPartyPlugin(plugin) && !mention.type.startsWith(`${pluginId}.`)) {
        throw new ExtensionConflictError({
          code: "CSP607",
          message: `Mention type "${mention.type}" of plugin "${pluginId}" must start with "${pluginId}.".`,
        });
      }
    }
  }

  /**
   * A namespace of display names belongs to ONE plugin, and a plugin loaded at
   * runtime namespaces it with its plugin id. Throws BEFORE any state is
   * mutated.
   */
  private validateDisplayNames(plugin: FrontendPlugin): void {
    const pluginId = plugin.metadata.pluginId;
    const seen = new Set<string>();
    for (const { namespace } of plugin.displayNames ?? []) {
      assertDisplayNameNamespaceFree({ namespace, pluginId });
      if (seen.has(namespace)) {
        throw pluginError({
          code: "CSP608",
          message: `Plugin "${pluginId}" declares the display-name namespace "${namespace}" twice.`,
        });
      }
      seen.add(namespace);
      if (!isFirstPartyPlugin(plugin) && !namespace.startsWith(`${pluginId}.`)) {
        throw pluginError({
          code: "CSP608",
          message: `Display-name namespace "${namespace}" of plugin "${pluginId}" must start with "${pluginId}.": namespaces of a plugin loaded at runtime carry its plugin id.`,
        });
      }
    }
  }

  register(plugin: FrontendPlugin) {
    const pluginId = plugin.metadata.pluginId;

    const registered = this.plugins.find((p) => p.metadata.pluginId === pluginId);
    if (registered) {
      // The very same plugin object again (a hot reload, a double mount) is a
      // no-op; a DIFFERENT plugin under a taken id is an error, never a warning.
      if (registered === plugin) return;
      const describe = (candidate: FrontendPlugin): string =>
        isFirstPartyPlugin(candidate) ? "a bundled plugin" : "a runtime plugin";
      throw new ExtensionConflictError({
          code: "CSP606",
          message: `Plugin id "${pluginId}" is already registered by ${describe(registered)}; ${describe(plugin)} cannot register under the same id.`,
        });
    }

    this.validateSettings(plugin);
    this.validateRoutes(plugin);
    this.validateExtensions(plugin);
    this.validateMentions(plugin);
    this.validateDisplayNames(plugin);
    assertApisProvidable({
      plugin,
      registered: this.plugins,
      firstParty: isFirstPartyPlugin(plugin),
    });

    console.log(`🔌 Registering frontend plugin: ${pluginId}`);
    this.plugins.push(plugin);

    for (const extension of plugin.extensions ?? []) {
      extensionOwners.set(extension, pluginId);
      // Replace, never mutate: consumers memoize on the array identity
      // (`useSlotExtensions` + `useMemo`), so an in-place push would leave
      // them on a stale list. The list is kept in the slot's deterministic
      // order (see `compareSlotExtensions`).
      this.extensions.set(
        extension.slot.id,
        [...(this.extensions.get(extension.slot.id) ?? []), extension].toSorted(
          (a, b) =>
            compareSlotExtensions({
              a,
              b,
              ownerOf: (candidate) => extensionOwners.get(candidate),
            }),
        ),
      );
    }

    // The routing half of the plugin's mention providers, so already-written
    // mentions resolve as soon as the plugin loads (no module-scope call).
    for (const mention of plugin.mentions ?? []) registerMentionRoutes(mention);
    for (const def of plugin.displayNames ?? []) {
      registerDisplayNameNamespace({ def, pluginId: plugin.metadata.pluginId });
    }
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

    // Remove exactly the extensions THIS plugin contributed (by identity, never
    // by id: another plugin's extension may not be touched).
    const own = new Set(plugin.extensions);
    for (const slotId of new Set(
      (plugin.extensions ?? []).map((extension) => extension.slot.id),
    )) {
      const slotExtensions = this.extensions.get(slotId);
      if (slotExtensions) {
        this.extensions.set(
          slotId,
          slotExtensions.filter((e) => !own.has(e)),
        );
      }
    }

    for (const mention of plugin.mentions ?? []) {
      unregisterMentionRoutes({ type: mention.type });
    }
    for (const def of plugin.displayNames ?? []) {
      unregisterDisplayNameNamespace({ namespace: def.namespace });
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
          resolvePluginRoutes({ plugin, plugins: this.plugins }).map((route) =>
            resolveAppRoute(route),
          ),
        ),
      };
    }
    return this.routesMemo.value;
  }

  private getRouteIndex(): ReadonlyMap<string, AppRoute> {
    if (this.routeIndexMemo?.version !== this.version) {
      this.routeIndexMemo = {
        version: this.version,
        value: new Map(this.getAllRoutes().map((route) => [route.id, route])),
      };
    }
    return this.routeIndexMemo.value;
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
    const route = this.getRouteIndex().get(routeId);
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

  /**
   * Whether plugins are still being loaded, so an address nobody registered
   * may still become one. The host's loader sets it; false everywhere else.
   */
  isLoading(): boolean {
    return this.loading;
  }

  /** Set by the host's plugin loader around loading the runtime plugins. */
  setLoading(loading: boolean): void {
    if (this.loading === loading) return;
    this.loading = loading;
    for (const listener of this.listeners) listener();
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
    for (const plugin of this.plugins) {
      for (const mention of plugin.mentions ?? []) {
        unregisterMentionRoutes({ type: mention.type });
      }
      for (const def of plugin.displayNames ?? []) {
        unregisterDisplayNameNamespace({ namespace: def.namespace });
      }
    }
    this.plugins = [];
    this.extensions.clear();
    this.incrementVersion();
  }
}

/**
 * The registry the app shell fills. Host only: whoever has it can remove another
 * plugin's pages and extensions.
 */
export const hostPluginRegistry = sharedState({
  key: "frontend-api.pluginRegistry",
  create: () => new PluginRegistry(),
});

/** What a plugin may read about the plugins loaded in the app. */
export type PluginRegistryView = Pick<
  PluginRegistry,
  | "getAllRoutes"
  | "getExtensions"
  | "getIaTree"
  | "getPlugins"
  | "getRedirects"
  | "getSettings"
  | "getVersion"
  | "hasPlugin"
  | "isLoading"
  | "resolveRoute"
  | "subscribe"
>;

/**
 * The plugins loaded in the app, with their routes and extensions. Read only: a
 * plugin contributes through `createFrontendPlugin`, and only the app shell adds
 * and removes plugins.
 */
export const pluginRegistry: PluginRegistryView = Object.freeze({
  getAllRoutes: () => hostPluginRegistry.getAllRoutes(),
  getExtensions: (slotId: string) => hostPluginRegistry.getExtensions(slotId),
  getIaTree: () => hostPluginRegistry.getIaTree(),
  getPlugins: () => hostPluginRegistry.getPlugins(),
  getRedirects: () => hostPluginRegistry.getRedirects(),
  getSettings: () => hostPluginRegistry.getSettings(),
  getVersion: () => hostPluginRegistry.getVersion(),
  hasPlugin: (pluginId: string) => hostPluginRegistry.hasPlugin(pluginId),
  isLoading: () => hostPluginRegistry.isLoading(),
  resolveRoute: (routeId: string, params?: Record<string, string>) =>
    hostPluginRegistry.resolveRoute(routeId, params),
  subscribe: (listener: RegistryListener) => hostPluginRegistry.subscribe(listener),
});

setSettingsRegistrySource({
  subscribe: (listener) => pluginRegistry.subscribe(listener),
  getSettings: () => pluginRegistry.getSettings(),
});
