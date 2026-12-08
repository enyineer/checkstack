import React from "react";
import { ApiRef } from "./api-ref";
import type { SlotDefinition } from "./slots";
import type { FrontendSettingsRegistrations } from "./settings";
import type {
  RouteDefinition,
  PluginMetadata,
  AccessRule,
  ResourceType,
} from "@checkstack/common";
import type { Signal } from "@checkstack/signal-common";

/**
 * Extract the context type from a SlotDefinition.
 */
export type SlotContext<T> = T extends SlotDefinition<infer C, unknown>
  ? C
  : never;

/**
 * Extract the metadata type from a SlotDefinition.
 */
export type SlotMetadata<T> = T extends SlotDefinition<unknown, infer M>
  ? M
  : never;

/**
 * Type-safe extension that infers component props and metadata from the
 * slot definition.
 *
 * The `metadata` field is always declared as optional on the base interface
 * so that aggregate types like `Extension[]` (used in
 * {@link FrontendPlugin.extensions}) accept extensions for slots that don't
 * declare metadata. The required-vs-optional distinction is enforced at
 * registration time by {@link createSlotExtension}, which narrows the input
 * shape based on the slot's metadata parameter.
 */
export interface Extension<
  TSlot extends SlotDefinition<unknown, unknown> = SlotDefinition<
    unknown,
    unknown
  >
> {
  id: string;
  slot: TSlot;
  /**
   * Eager component. Use for LIGHT, always-rendered contributions (navbar,
   * user-menu items) where code-splitting would just add a load flash. Exactly
   * one of `component` / `load` is set.
   */
  component?: React.ComponentType<SlotContext<TSlot>>;
  /**
   * Lazy loader for HEAVY or page-scoped contributions. The framework wraps it
   * in React.lazy + Suspense + a per-plugin error boundary (see
   * `getLazyContribution`), so the chunk loads on demand and a failure is
   * contained to this contribution. Named exports: `() => import("./X").then(
   * (m) => ({ default: m.X }))`.
   */
  load?: () => Promise<{
    default: React.ComponentType<SlotContext<TSlot>>;
  }>;
  metadata?: SlotMetadata<TSlot>;
}

/** A contribution is provided either eagerly (`component`) or lazily (`load`). */
type SlotExtensionImpl<TSlot extends SlotDefinition<unknown, unknown>> =
  | {
      component: React.ComponentType<SlotContext<TSlot>>;
      load?: never;
    }
  | {
      load: () => Promise<{
        default: React.ComponentType<SlotContext<TSlot>>;
      }>;
      component?: never;
    };

/**
 * Input shape for `createSlotExtension`. Requires `metadata` when the slot
 * declares a non-`undefined` metadata type, forbids it otherwise, and requires
 * exactly one of `component` (eager) / `load` (lazy).
 */
type SlotExtensionInput<TSlot extends SlotDefinition<unknown, unknown>> =
  SlotMetadata<TSlot> extends undefined
    ? { id: string; metadata?: undefined } & SlotExtensionImpl<TSlot>
    : { id: string; metadata: SlotMetadata<TSlot> } & SlotExtensionImpl<TSlot>;

/**
 * Helper to create a type-safe extension from a slot definition.
 * Ensures the component props match the slot's expected context and that
 * `metadata` matches the slot's metadata contract (required when the slot
 * declares typed metadata, forbidden otherwise).
 */
export function createSlotExtension<
  TSlot extends SlotDefinition<unknown, unknown>
>(slot: TSlot, extension: SlotExtensionInput<TSlot>): Extension<TSlot> {
  return {
    ...extension,
    slot,
  } as Extension<TSlot>;
}

/**
 * Route configuration for a frontend plugin.
 * Uses RouteDefinition from the plugin's common package.
 */
/**
 * Team-capability gate for a management route/nav entry. When present, the route
 * guard and the sidebar treat the surface as accessible if the user holds the
 * route's global `accessRule` OR a team of theirs can create/manage the
 * `objectType` (or, via `parentType`, manage the parent - e.g. managing a
 * `catalog.system` unlocks the incidents surface). Lets team-scoped users reach
 * management pages they hold no global rule for. Resolved via
 * `accessApi.useCanAccessType`.
 */
export interface ManageCapability {
  /**
   * The resource type this surface manages, e.g. `incidentResourceTypes.incident`
   * (`"incident.incident"`). Use an exported `*ResourceTypes` constant, not a raw
   * string.
   */
  objectType: ResourceType;
  /**
   * Optional parent type the resource is created "for" (mirrors the backend
   * contract's `instanceAccess.create.parent.resourceType`), e.g.
   * `catalogResourceTypes.system`. Managing a parent unlocks the child's surface.
   */
  parentType?: ResourceType;
}

/** Context passed to a nav entry's {@link NavPresentation.isVisible} predicate. */
export interface NavVisibilityContext {
  /** The current user's granted access-rule IDs (as `isAccessRuleSatisfied` expects). */
  accessRules: string[];
  isAuthenticated: boolean;
  /**
   * True when the user is a member or manager of at least one team. Use for
   * entries a team-scoped user should reach without a global rule (e.g. the
   * Teams page shown to any team member/manager).
   */
  isInAnyTeam: boolean;
}

/**
 * How a LISTED route is presented as a child entry in the sidebar. Where the
 * entry sits, its label and its order come from the route's IA placement
 * (`route.ia`, declared in the plugin's `*-common` routes); this object only
 * carries presentation and visibility. A route is listed when its
 * `ia.parent` is set and `ia.listed !== false`, with or without `nav`.
 */
export interface NavPresentation {
  /** Icon for the entry (lucide-react icons satisfy this shape). Optional. */
  icon?: React.ComponentType<{ className?: string }>;
  /**
   * Access rule gating sidebar VISIBILITY. Defaults to the route's `accessRule`.
   * Override to surface the entry on a broader rule than the page requires
   * (e.g. show on `read` while the page itself needs `manage`).
   */
  accessRule?: AccessRule;
  /**
   * Team-capability gate for sidebar visibility. Defaults to the route's
   * `manageCapability`. When present, the entry is shown if `accessRule` is
   * satisfied OR the user can create/manage the type (or its parent) via a team.
   */
  manageCapability?: ManageCapability;
  /**
   * Dynamic visibility predicate, evaluated with the current user's access
   * rules and auth state. Use for entries whose visibility cannot be expressed
   * as a single static `accessRule`:
   *  - the Queue and cache entry, visible only if the user can read at least
   *    one of the tabs contributed by other plugins at runtime;
   *  - per-user entries (e.g. notification settings) that require an
   *    authenticated user rather than a specific rule.
   * Evaluated IN ADDITION to `accessRule` (both must pass). Returning `false`
   * hides the entry.
   */
  isVisible?: (context: NavVisibilityContext) => boolean;
}

/**
 * @deprecated Use {@link NavPresentation}. `group`, `label` and `order` were
 * removed: placement now comes from the route's IA (`RouteSpec.ia`).
 */
export type NavEntry = NavPresentation;

/**
 * A query-aware redirect for an old URL that a plain `RouteSpec.legacy` path
 * cannot express (the target depends on the query string).
 */
export interface LegacyRedirect {
  /** Absolute old path pattern, e.g. `/auth/settings`. */
  from: string;
  /**
   * Build the new URL (path plus optional `?query`) from the matched params and
   * the old query string.
   */
  to: (context: {
    params: Record<string, string>;
    search: URLSearchParams;
  }) => string;
}

/** Fields common to every route, regardless of eager/lazy. */
interface PluginRouteBase {
  /** Route definition from common package */
  route: RouteDefinition;
  /**
   * Page title.
   * @deprecated The page's name now comes from `route.ia.label`; kept for one
   * minor release.
   */
  title?: string;
  /** Access rule required to access this route (use access object from common package) */
  accessRule?: AccessRule;
  /**
   * Team-capability gate. When set, the route guard and sidebar allow the route
   * if the user holds `accessRule` (global RBAC) OR can create/manage the
   * declared type via a team grant (ReBAC). Use on management routes so
   * team-scoped users can reach the surfaces they can actually use. The sidebar
   * inherits this for the nav entry unless `nav.manageCapability` overrides it.
   */
  manageCapability?: ManageCapability;
  /**
   * Sidebar presentation of a listed route (icon, visibility overrides). The
   * entry's place, label and order come from `route.ia`.
   */
  nav?: NavPresentation;
  /**
   * Which chrome the route renders in:
   *  - `"app"` (default): the authenticated app shell;
   *  - `"minimal"`: auth flows (rendered in the app shell until the Porcelain
   *    shell ships its minimal layout);
   *  - `"none"`: no chrome at all - public/standalone surfaces (e.g. a
   *    published status page). The route still lives inside the API/session
   *    providers, so it can call the API.
   */
  chrome?: "app" | "minimal" | "none";
  /** @deprecated Use `chrome: "none"`. */
  standalone?: boolean;
  /**
   * Which global scope controls the top bar shows for this page (see
   * `useGlobalScope`). Default `{ environment: true, time: false }`: a page
   * that reads data over time opts in with `time: true`.
   */
  scope?: RouteScope;
  /** The page supports wall mode (`?kiosk`): no chrome, forced dark theme. */
  kiosk?: boolean;
  /**
   * Record visits to this page in the user's Recent list. For a detail page,
   * name the resource it shows (`resourceType` + the route param holding the
   * id) so the Recent entry points at the object; `true` records the page.
   * Listed level-2 pages are recorded without this.
   */
  recent?: true | { resourceType: ResourceType; idParam: string };
}

/** Global scope controls a route shows in the top bar. */
export interface RouteScope {
  environment?: boolean;
  time?: boolean;
}

/**
 * Route configuration for a frontend plugin. Provide EXACTLY one of:
 *  - `load` (default): a lazy page loader. The framework code-splits the page
 *    and wraps it in Suspense + a per-plugin error boundary (see
 *    `getLazyContribution`), so the chunk is fetched on navigation, never in
 *    the initial load. Named-export pages: `() => import("./pages/Foo").then(
 *    (m) => ({ default: m.Foo }))`.
 *  - `element`: an eagerly-rendered element. Reserve for the rare page that
 *    must paint without a chunk fetch (e.g. the login page on the
 *    unauthenticated critical path).
 */
export type PluginRoute = PluginRouteBase &
  (
    | { load: () => Promise<{ default: React.ComponentType }>; element?: never }
    | { element: React.ReactNode; load?: never }
  );

/**
 * Frontend plugin configuration.
 * Uses PluginMetadata from the common package for consistent plugin identification.
 */
export interface FrontendPlugin {
  /** Plugin metadata from the common package (contains pluginId) */
  metadata: PluginMetadata;
  extensions?: Extension[];
  apis?: {
    ref: ApiRef<unknown>;
    factory: (deps: { get: <T>(ref: ApiRef<T>) => T }) => unknown;
  }[];
  routes?: PluginRoute[];

  /**
   * Query-aware redirects for old URLs whose target depends on the query
   * string. Plain renames belong in the route's `RouteSpec.legacy` instead.
   */
  redirects?: LegacyRedirect[];

  /**
   * Settings pages this plugin owns and sections it contributes to other
   * plugins' settings pages (descriptors from the plugin's `*-common`). The
   * page itself is still a route under `/settings/<page>`; this registration
   * feeds the settings shell's nav, search, section tabs and page gate.
   */
  settings?: FrontendSettingsRegistrations;

  /**
   * Foreign signals that should also invalidate this plugin's react-query
   * cache (`[[pluginId]]`) when received. The signal's own plugin will already
   * be auto-invalidated; this opts the current plugin in as well.
   *
   * Use ONLY for genuine cross-plugin reactivity (e.g. dependency-frontend
   * needs to refetch when healthcheck status changes because dependency
   * payloads embed system status). Same-plugin signals are handled
   * automatically and must not be listed here.
   */
  foreignSignals?: Signal<unknown>[];

  /**
   * The plugin's OWN signal definitions that carry a `resourceKey`, registered
   * so the auto-invalidator can recover the extractor from a received signal's
   * id and scope invalidation to the matching resource instead of the whole
   * plugin cache. Only signals with a `resourceKey` benefit from being listed;
   * a signal without one keeps the default blanket-plugin invalidation whether
   * listed or not. Same-plugin auto-invalidation still works for unlisted
   * signals - listing only unlocks the narrower resource-scoped path.
   */
  signals?: Signal<unknown>[];
}

export function createFrontendPlugin(plugin: FrontendPlugin): FrontendPlugin {
  return plugin;
}
