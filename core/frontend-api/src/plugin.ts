import React from "react";
import { ApiRef } from "./api-ref";
import {
  DashboardSlot,
  ShellHeadlessSlot,
  type DashboardSectionMetadata,
  type SlotDefinition,
} from "./slots";
import type { FrontendSettingsRegistrations } from "./settings";
import type {
  RouteDefinition,
  PluginMetadata,
  AccessRule,
  ResourceType,
} from "@checkstack/common";
import type { Signal } from "@checkstack/signal-common";
import type { MentionProvider } from "./mentions";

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

declare const extensionBrand: unique symbol;

/**
 * Props of the component a slot's extensions render. A slot without a context
 * renders its extensions with no props at all.
 */
export type SlotComponentProps<TSlot> =
  SlotContext<TSlot> extends undefined
    ? Record<never, never>
    : SlotContext<TSlot>;

/**
 * Type-safe extension that infers component props and metadata from the
 * slot definition.
 *
 * Extensions are BRANDED: the only way to get one is {@link createSlotExtension}
 * or one of the `define*` helpers / {@link extensionScope} methods built on it,
 * so a raw `{ id, slot, component }` literal does not compile in
 * {@link FrontendPlugin.extensions}. Those helpers are what check the
 * component against the slot's context and require `metadata` exactly when the
 * slot declares it.
 *
 * The `metadata` field stays optional on this interface so that aggregate types
 * like `Extension[]` accept extensions for slots that declare no metadata.
 */
export interface Extension<
  TSlot extends SlotDefinition<unknown, unknown> = SlotDefinition<
    unknown,
    unknown
  >
> {
  readonly [extensionBrand]: true;
  id: string;
  slot: TSlot;
  /**
   * Eager component. Use for LIGHT, always-rendered contributions (navbar,
   * user-menu items) where code-splitting would just add a load flash. At most
   * one of `component` / `load` is set; a metadata-only extension sets neither.
   */
  component?: React.ComponentType<SlotComponentProps<TSlot>>;
  /**
   * Lazy loader for HEAVY or page-scoped contributions. The framework wraps it
   * in React.lazy + Suspense + a per-plugin error boundary (see
   * `getLazyContribution`), so the chunk loads on demand and a failure is
   * contained to this contribution. Named exports: `() => import("./X").then(
   * (m) => ({ default: m.X }))`.
   */
  load?: () => Promise<{
    default: React.ComponentType<SlotComponentProps<TSlot>>;
  }>;
  metadata?: SlotMetadata<TSlot>;
}

/** A contribution is provided either eagerly (`component`) or lazily (`load`). */
type SlotExtensionImpl<TSlot extends SlotDefinition<unknown, unknown>> =
  | {
      component: React.ComponentType<SlotComponentProps<TSlot>>;
      load?: never;
    }
  | {
      load: () => Promise<{
        default: React.ComponentType<SlotComponentProps<TSlot>>;
      }>;
      component?: never;
    };

/**
 * Input shape for `createSlotExtension`. Requires `metadata` when the slot
 * declares a non-`undefined` metadata type, forbids it otherwise, and requires
 * exactly one of `component` (eager) / `load` (lazy).
 */
export type SlotExtensionInput<TSlot extends SlotDefinition<unknown, unknown>> =
  SlotMetadata<TSlot> extends undefined
    ? { id: string; metadata?: undefined } & SlotExtensionImpl<TSlot>
    : { id: string; metadata: SlotMetadata<TSlot> } & SlotExtensionImpl<TSlot>;

/**
 * Input shape for `defineMetadataExtension`: an extension that exists only for
 * its `metadata` (system actions, automation option resolvers, tour chapters,
 * ...). It has no component, so the slot's consumers read the metadata and
 * nothing is rendered.
 */
export type MetadataExtensionInput<TSlot extends SlotDefinition<unknown, unknown>> =
  { id: string; metadata: SlotMetadata<TSlot> };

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
 * An extension with metadata and nothing to render. Use it for slots whose
 * consumers only read `metadata`; there is no `component: () => null`.
 */
export function defineMetadataExtension<
  TSlot extends SlotDefinition<unknown, unknown>
>(slot: TSlot, extension: MetadataExtensionInput<TSlot>): Extension<TSlot> {
  return { ...extension, slot } as Extension<TSlot>;
}

/** Input of {@link defineHeadless}: a component that renders nothing visible. */
export type HeadlessInput = { id: string } & SlotExtensionImpl<
  typeof ShellHeadlessSlot
>;

/**
 * A headless component mounted ONCE by the app shell (a synchronizer, a guard,
 * a registrar). It renders nothing visible and is also mounted in kiosk mode.
 */
export function defineHeadless(input: HeadlessInput): Extension<typeof ShellHeadlessSlot> {
  return createSlotExtension(ShellHeadlessSlot, input);
}

/**
 * Input of {@link defineDashboardWidget}: a dashboard section together with how
 * it presents itself as a widget on configurable dashboards. `title`,
 * `description`, `icon` and `defaultSize` label it in the widget picker;
 * `priority` positions it on the stacked fallback dashboard.
 */
export type DashboardWidgetInput = { id: string } & DashboardSectionMetadata &
  SlotExtensionImpl<typeof DashboardSlot>;

/**
 * A section on the dashboard. The `id` doubles as the widget id stored in saved
 * dashboard layouts, so it must never change.
 */
export function defineDashboardWidget({
  id,
  priority,
  title,
  description,
  icon,
  defaultSize,
  ...impl
}: DashboardWidgetInput): Extension<typeof DashboardSlot> {
  return createSlotExtension(DashboardSlot, {
    id,
    metadata: { priority, title, description, icon, defaultSize },
    ...impl,
  } as SlotExtensionInput<typeof DashboardSlot>);
}

/**
 * Extension factory bound to ONE plugin. Every `id` you pass is LOCAL and gets
 * the plugin id prefixed (`"system-tab.incidents"` becomes
 * `"incident.system-tab.incidents"`), so ids are never typed twice and cannot
 * be mistyped. Passing an id that already carries the prefix throws.
 */
export interface ExtensionScope {
  /** The plugin id every extension id is prefixed with. */
  readonly idPrefix: string;
  /** The full id a local id becomes. */
  fullId(localId: string): string;
  /** An extension for `slot` (see {@link createSlotExtension}). */
  slot<TSlot extends SlotDefinition<unknown, unknown>>(
    slot: TSlot,
    extension: SlotExtensionInput<TSlot>,
  ): Extension<TSlot>;
  /** A metadata-only extension (see {@link defineMetadataExtension}). */
  metadata<TSlot extends SlotDefinition<unknown, unknown>>(
    slot: TSlot,
    extension: MetadataExtensionInput<TSlot>,
  ): Extension<TSlot>;
  /** A headless shell component (see {@link defineHeadless}). */
  headless(input: HeadlessInput): Extension<typeof ShellHeadlessSlot>;
  /** A dashboard section / widget (see {@link defineDashboardWidget}). */
  dashboardWidget(input: DashboardWidgetInput): Extension<typeof DashboardSlot>;
}

/**
 * Create the {@link ExtensionScope} of a plugin.
 *
 * `idPrefix` defaults to the plugin id. Override it only where a plugin
 * contributes on behalf of another feature and the persisted ids already carry
 * that feature's name (catalog contributes the automation tab as
 * `automation.system-tab.automations`).
 */
export function extensionScope({
  pluginId,
  idPrefix = pluginId,
}: {
  pluginId: string;
  idPrefix?: string;
}): ExtensionScope {
  const fullId = (localId: string): string => {
    if (localId.startsWith(`${idPrefix}.`)) {
      throw new Error(
        `Extension id "${localId}" already starts with "${idPrefix}.": pass the local part only, the scope adds the prefix.`,
      );
    }
    return `${idPrefix}.${localId}`;
  };
  return {
    idPrefix,
    fullId,
    slot: (slot, extension) =>
      createSlotExtension(slot, {
        ...extension,
        id: fullId(extension.id),
      } as typeof extension),
    metadata: (slot, extension) =>
      defineMetadataExtension(slot, { ...extension, id: fullId(extension.id) }),
    headless: (input) => defineHeadless({ ...input, id: fullId(input.id) }),
    dashboardWidget: (input) =>
      defineDashboardWidget({ ...input, id: fullId(input.id) }),
  };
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
  /**
   * True when the user manages at least one team (not just a member). Use for
   * entries that exist to CHANGE a team (settings show only what you can
   * change), e.g. Teams and access for a team manager without a global rule.
   */
  managesAnyTeam: boolean;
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
 * Slot id of the welcome tour's chapters. The tips plugin owns the slot
 * (`TourChaptersSlot` in `tips-common`) and the panel that reads it; the id
 * lives here so {@link createFrontendPlugin} can turn a plugin's `tour` field
 * into the extension without the platform importing the tips package.
 */
export const TOUR_CHAPTERS_SLOT_ID = "tips.tour.chapters";

/**
 * The shape of a tour contribution (`defineTourContribution` in `tips-common`
 * returns it). Structural on purpose: the tour model belongs to the tips
 * packages, the plugin shape only carries it.
 */
export interface PluginTourContribution {
  readonly chapters: readonly unknown[];
  readonly steps: readonly unknown[];
  readonly exempt: readonly unknown[];
}

/** A plugin's contribution to the welcome tour (`FrontendPluginDefinition.tour`). */
export interface PluginTour {
  /** The `defineTourContribution(...)` result of the plugin's `*-common`. */
  contribution: PluginTourContribution;
  /**
   * Optional done detection, keyed `<chapterId>/<stepId>`. Each value is a
   * React hook (called from a per-step component, so the hook count is stable)
   * returning true when the step is really done, false when not yet, and
   * `undefined` while unknown. Keep these on queries the page already makes.
   */
  stepDone?: Record<string, () => boolean | undefined>;
}

/**
 * Routing half of a cross-entity mention provider (see `mentions.ts`). Declared
 * on the plugin that owns the record type; the registry installs it when the
 * plugin registers, so already-written mentions resolve as soon as the plugin
 * loads and independently of anything React renders. The search half installs
 * later from a headless component (it needs an RPC client).
 */
export type PluginMention = Pick<
  MentionProvider,
  "type" | "displayName" | "toRoute"
>;

/**
 * Frontend plugin configuration.
 * Uses PluginMetadata from the common package for consistent plugin identification.
 */
export interface FrontendPlugin {
  /** Plugin metadata from the common package (contains pluginId) */
  metadata: PluginMetadata;
  /**
   * What the plugin contributes to other plugins' slots. Build them with the
   * plugin's {@link extensionScope} (local ids, prefixed for you) or the
   * `define*` helpers; raw object literals do not compile.
   */
  extensions?: Extension[];
  /** API implementations the plugin provides (omit when it provides none). */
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
   * Mention providers for the record types this plugin owns (routing half).
   * Installed when the plugin registers; no module-scope call needed.
   */
  mentions?: PluginMention[];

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

/** What {@link createFrontendPlugin} accepts: a plugin plus its `tour`. */
export interface FrontendPluginDefinition extends FrontendPlugin {
  /**
   * The plugin's chapters of the welcome tour. `createFrontendPlugin` turns it
   * into the extension (`<pluginId>.tour`) the tips plugin reads, so no wrapper
   * or hand-written id is needed.
   */
  tour?: PluginTour;
}

export function createFrontendPlugin({
  tour,
  ...plugin
}: FrontendPluginDefinition): FrontendPlugin {
  if (!tour) return plugin;
  const tourExtension = defineMetadataExtension(
    { id: TOUR_CHAPTERS_SLOT_ID } as SlotDefinition<
      undefined,
      { contribution: PluginTourContribution; stepDone?: PluginTour["stepDone"] }
    >,
    {
      id: `${plugin.metadata.pluginId}.tour`,
      metadata: { contribution: tour.contribution, stepDone: tour.stepDone },
    },
  );
  return { ...plugin, extensions: [...(plugin.extensions ?? []), tourExtension] };
}
