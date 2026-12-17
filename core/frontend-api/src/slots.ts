import type React from "react";
import type {
  AccessRule,
  Gate,
  IaNodeId,
  StatusKind,
  Text,
} from "@checkstack/common";

/**
 * A type-safe slot definition that can be exported from plugin common packages.
 *
 * @typeParam TContext  - Props passed to every extension component at render time.
 * @typeParam TMetadata - Static descriptor each extension declares at registration time
 *                        (e.g. label, icon, ordering, access rules). Use `undefined`
 *                        (the default) when the slot just renders components without
 *                        per-extension metadata.
 */
export interface SlotDefinition<TContext = undefined, TMetadata = undefined> {
  /** Unique slot identifier, recommended format: "plugin-name.area.purpose" */
  readonly id: string;
  /**
   * Per-row slots only: the values that decide whether a filler must re-render
   * (see {@link CreateSlotOptions.contextKey}). Declared as a method so slots
   * of different context types stay assignable to `SlotDefinition<unknown>`.
   */
  contextKey?(context: TContext): readonly unknown[];
  /** Phantom type for context type inference - do not use directly */
  readonly _contextType?: TContext;
  /** Phantom type for metadata type inference - do not use directly */
  readonly _metadataType?: TMetadata;
}

/**
 * Creates a type-safe slot definition that can be exported from any package.
 *
 * @example
 * // Render-only slot (no metadata)
 * export const MyPanelSlot = createSlot<{ systemId: string }>(
 *   "my-plugin.panel"
 * );
 *
 * @example
 * // Slot whose extensions declare metadata at registration time
 * interface InfrastructureTabMetadata {
 *   label: string;
 *   icon: React.ComponentType<{ className?: string }>;
 *   // A serializable Gate, never a bare AccessRule (see CreateSlotArgs).
 *   gate: Gate;
 *   order?: number;
 * }
 * export const InfrastructureTabsSlot = createSlot<
 *   { canUpdate: boolean },
 *   InfrastructureTabMetadata
 * >("infrastructure.tabs");
 */
export function createSlot<TContext = undefined, TMetadata = undefined>(
  id: string,
  ...options: CreateSlotArgs<TContext, TMetadata>
): SlotDefinition<TContext, TMetadata>;
export function createSlot<TContext, TMetadata>(
  id: string,
  options: CreateSlotOptions<TContext> = {},
): SlotDefinition<TContext, TMetadata> {
  return {
    id,
    ...(options.contextKey ? { contextKey: options.contextKey } : {}),
  } as SlotDefinition<TContext, TMetadata>;
}

type IsAnyType<T> = 0 extends 1 & T ? true : false;
type GuardDepth = readonly unknown[];

/**
 * True when `T` carries a bare {@link AccessRule} anywhere a consumer could
 * read it: a property, an array element or the return value of a function
 * property, a few levels deep. A {@link Gate} is the one allowed carrier of
 * rules (it is evaluated by `evaluateGate`, team-aware), so the walk stops at
 * a gate.
 */
export type CarriesBareAccessRule<
  T,
  Depth extends GuardDepth = [],
> = Depth["length"] extends 5
  ? false
  : IsAnyType<T> extends true
    ? false
    : T extends Gate
      ? false
      : T extends AccessRule
        ? true
        : T extends (...args: never[]) => infer R
          ? CarriesBareAccessRule<R, [...Depth, 0]>
          : T extends readonly (infer E)[]
            ? CarriesBareAccessRule<E, [...Depth, 0]>
            : T extends object
              ? true extends {
                  [K in keyof T]-?: CarriesBareAccessRule<T[K], [...Depth, 0]>;
                }[keyof T]
                ? true
                : false
              : false;

/**
 * The arguments after `id` of `createSlot`: slot metadata gates with a
 * serializable {@link Gate} (`gate?: Gate`, evaluated with `useGateAccess` /
 * `evaluateGate`), never with a bare `AccessRule`. A bare rule is checked
 * against global rules only and silently hides the surface from team-scoped
 * callers the target route admits (`.claude/rules/rlac.md`), so metadata that
 * carries one turns the arguments into an unsatisfiable error tuple: the
 * `createSlot` call does not compile.
 */
export type CreateSlotArgs<TContext, TMetadata> =
  true extends CarriesBareAccessRule<TMetadata>
    ? [
        slotMetadataError: "Slot metadata must gate with `gate: Gate`, not a bare AccessRule",
        never,
      ]
    : [options?: CreateSlotOptions<TContext>];

/** Options of {@link createSlot}. */
export interface CreateSlotOptions<TContext> {
  /**
   * Declare this on a slot mounted PER ROW of a list or table (every visible
   * row hosts every registered filler, so a wasted render is multiplied by rows
   * x fillers). Return the values a filler's output depends on: an array of
   * primitives and referentially stable values (the row's id, the version of
   * its record, a memoized list). `ExtensionSlot` re-renders the fillers only
   * when an entry changes (`Object.is`), instead of comparing every context
   * value, so a context that carries a fresh object for the same row (a
   * refetched record) no longer re-renders the row.
   *
   * Everything a filler reads from the context must be reflected in the key;
   * a value missing from it goes stale. Slots without a key compare their
   * context values shallowly, and in development `ExtensionSlot` warns once per
   * slot when a context value is rebuilt on every render.
   *
   * @example
   * createSlot<{ system: System; resolvedStatus?: StatusKind }>(
   *   "plugin.catalog.system-state-badges",
   *   { contextKey: ({ system, resolvedStatus }) => [system.id, String(system.updatedAt), resolvedStatus] },
   * );
   */
  contextKey?: (context: TContext) => readonly unknown[];
}

/**
 * Core layout slots - no context required
 *
 * `DashboardSlot` extensions declare a `priority` in their metadata; the slot
 * renders them sorted ascending (lower = first). Unspecified priority
 * defaults to 0. This lets plugins position their dashboard contributions
 * relative to the platform-owned sections without a fixed slot per position.
 */
export const DashboardSlot = createSlot<undefined, DashboardSectionMetadata>(
  "dashboard",
);

/**
 * Metadata of a {@link DashboardSlot} section. Besides its position, a section
 * may describe itself so it can be offered as a **widget** on configurable
 * (home) dashboards: `title` and `description` label it in the widget picker,
 * `icon` decorates the picker tile, and `defaultSize` is its initial grid size
 * (24 columns wide, 30px rows). Every field is optional; a section without a
 * title is still placeable, labelled by its extension id.
 */
export interface DashboardSectionMetadata {
  priority?: number;
  title?: Text;
  description?: Text;
  icon?: React.ComponentType<{ className?: string }>;
  defaultSize?: { w: number; h: number };
}

/** Metadata of a {@link HomeSectionSlot} extension. */
export interface HomeSectionMetadata {
  /** Stable section id, lowercase, e.g. `triage` or `pinned-dashboards`. */
  id: string;
  /** Position within the band (lower first). Triage is `0`; leave room between sections. */
  order?: number;
  /** Gate a visitor must pass (team-aware); omit for everyone. */
  gate?: Gate;
  /**
   * Renders Home's header (the one h1) and, first under it,
   * `<ExtensionSlot slot={HomeTopSlot} />`; the shell then renders neither.
   * Always top band. Without one the shell renders "Home".
   */
  pageTitle?: boolean;
  /** `"top"` (default, fixed) or `"lower"` (collapsible, hideable). */
  band?: "top" | "lower";
  /** Label of the collapsed row and the Customize menu. Default: the id. */
  title?: string;
  /** Lower band only: may the user hide it. Default `true`. */
  hideable?: boolean;
  /** pageTitle: eager loading frame. */
  fallback?: React.ComponentType;
}

/** Context of a {@link HomeSectionSlot} filler. */
export interface HomeSectionContext {
  /** Render ONE `CollapsedSectionRow` (or nothing). Never true in the top band. */
  collapsed: boolean;
  /** Expand the section. Stable. */
  expand: () => void;
}

/**
 * A section of the home page (`/`), in the top band (always shown, stacked by
 * `order`) or the lower band (`band: "lower"`: one line while Home is red,
 * hideable). Triage is the top band (`triage`, order 0). With no section,
 * `/` renders the {@link DashboardSlot} sections.
 */
export const HomeSectionSlot = createSlot<
  HomeSectionContext,
  HomeSectionMetadata
>("core.home-section");

/** One compact line (or nothing) between the verdict and "Needs attention". */
export const HomeAttentionInsertSlot = createSlot("core.home.attention-insert");

/** Warning chips in the verdict bar (queue lag). */
export const HomeVerdictWarningSlot = createSlot("core.home.verdict-warning");

/**
 * Context for {@link AppStatusSlot}: a filler reports the worst status it
 * knows about (or `undefined` when it has nothing to say / cannot see
 * anything), keyed by its own source id so several fillers can contribute.
 */
export interface AppStatusSlotContext {
  reportStatus: (sourceId: string, status?: StatusKind) => void;
}

/**
 * Headless slot mounted ONCE by the app shell. Domain plugins fill it with a
 * component that renders nothing and reports "the worst status across what
 * this user can see"; the shell combines the reports with `worstStatus` and
 * drives the live favicon from them. The shell stays ignorant of which
 * domains register (dependency direction: the platform defines the slot,
 * the owning plugin supplies the data).
 */
export const AppStatusSlot = createSlot<AppStatusSlotContext>(
  "core.layout.app-status",
);

/**
 * Headless components mounted ONCE by the app shell (synchronizers, guards,
 * registrars). They render nothing visible. Use this instead of hiding a
 * headless component inside a visible slot. Also mounted in kiosk mode.
 */
export const ShellHeadlessSlot = createSlot("core.shell.headless");

/** The top bar's search entry (the command palette trigger). */
export const TopBarSearchSlot = createSlot("core.shell.topbar.search");

/** Metadata of a {@link TopBarScopeSlot} extension. */
export interface TopBarScopeMetadata {
  /** Which global scope control the extension renders. */
  kind: "environment";
}

/**
 * Global scope controls the shell cannot own because a domain plugin owns the
 * data (the environment picker is contributed by the catalog plugin). Shown on
 * every app page whose route keeps `scope.environment` on (the default).
 */
export const TopBarScopeSlot = createSlot<undefined, TopBarScopeMetadata>(
  "core.shell.topbar.scope",
);

/** Metadata of a {@link TopBarActionsSlot} extension. */
export interface TopBarActionsMetadata {
  /** Fixed position group, left to right: notifications, then account. */
  position: "notifications" | "account";
  /** Order within the group (lower first, default 0). */
  priority?: number;
}

/** Right-hand top bar actions: notification bell and account menu. */
export const TopBarActionsSlot = createSlot<undefined, TopBarActionsMetadata>(
  "core.shell.topbar.actions",
);

/**
 * Content rendered at the top of Home (`/`), right under the page title and
 * above the rest of the page. Used for one-time, dismissable cards such as the
 * welcome tour. A filler renders nothing when it has nothing to say. The
 * section that renders Home's title (`pageTitle` in
 * {@link HomeSectionMetadata}) mounts it; otherwise the shell does.
 */
export const HomeTopSlot = createSlot("core.home.top");

/** Metadata of a {@link ShellRightPanelSlot} extension. */
export interface ShellRightPanelMetadata {
  /** Stable id; the open panel is kept in the URL as `?panel=<id>`. */
  id: string;
  /** Label of the top bar toggle button and the panel heading. */
  label: Text;
  /** Keyboard shortcut, e.g. `"mod+j"` (mod = Cmd on macOS, Ctrl elsewhere). */
  shortcut?: string;
  /**
   * Do not render a top bar toggle: the panel is opened from elsewhere (a
   * menu entry, a card, a link such as `?panel=<id>`). Its shortcut still works.
   */
  hideToggle?: boolean;
  /**
   * Other URL params the panel owns (e.g. the tour's `chapter`). The shell
   * keeps an open panel open across navigation and carries these along with
   * `?panel=`, so a link that leaves them out does not reset the panel.
   */
  keepParams?: readonly string[];
  /**
   * Gate the panel needs. The shell shows the toggle, registers the shortcut
   * and mounts the panel only for users who pass it (`useGateAccess`), so
   * nobody gets a button that opens a "no access" screen.
   */
  gate?: Gate;
}

/** Context of a {@link ShellRightPanelSlot} extension. */
export interface ShellRightPanelContext {
  /** Close the panel. */
  onClose: () => void;
}

/**
 * Page-aware right-hand panels (the Assistant). The shell renders a toggle in
 * the top bar for each registered panel and mounts the open one as a right
 * column (a sheet on small screens).
 */
export const ShellRightPanelSlot = createSlot<
  ShellRightPanelContext,
  ShellRightPanelMetadata
>("core.shell.right-panel");

/** Context of a {@link SidebarTopBandSlot} extension. */
export interface SidebarTopBandContext {
  /** `docked` shows full rows; `rail` shows one compact item with a flyout. */
  mode: "docked" | "rail";
  /** Called after an entry was clicked (closes the mobile drawer). */
  onNavigate?: () => void;
}

/** Metadata of a {@link SidebarTopBandSlot} extension. */
export interface SidebarTopBandMetadata {
  priority?: number;
}

/** The band above the level-1 sidebar entries (Starred and Recent). */
export const SidebarTopBandSlot = createSlot<
  SidebarTopBandContext,
  SidebarTopBandMetadata
>("core.shell.sidebar.top");

/** Context of an {@link IaBadgeSlot} extension. */
export interface IaBadgeContext {
  /** `docked`: a count; `rail`: a small mark with an aria label. */
  mode: "docked" | "rail";
}

/** Metadata of an {@link IaBadgeSlot} extension. */
export interface IaBadgeMetadata {
  /** The level-1 IA node the badge decorates. */
  node: IaNodeId;
}

/**
 * A live badge on a level-1 sidebar entry (e.g. open incidents). The filler
 * renders nothing when there is nothing to report.
 */
export const IaBadgeSlot = createSlot<IaBadgeContext, IaBadgeMetadata>(
  "core.shell.ia-badge",
);

/** Context of a {@link NavItemDecoratorSlot} extension. */
export interface NavItemDecoratorContext {
  resourceType: string;
  resourceId: string;
  /**
   * Ids of EVERY Starred / Recent item of this resource type, sorted and
   * referentially stable between renders. A decorator that needs data per
   * resource issues ONE bulk read keyed on this list: every row then shares
   * the same query (deduped) instead of fetching row by row.
   */
  siblingIds: readonly string[];
}

/** Metadata of a {@link NavItemDecoratorSlot} extension. */
export interface NavItemDecoratorMetadata {
  /** Qualified resource type the decorator handles, e.g. `catalog.system`. */
  resourceType: string;
}

/**
 * A small decoration (usually a status glyph) before a Starred / Recent entry
 * that points at a resource. Domain plugins contribute one per resource type
 * they own, so the navigation plugin never imports a domain package.
 */
export const NavItemDecoratorSlot = createSlot<
  NavItemDecoratorContext,
  NavItemDecoratorMetadata
>("core.shell.nav-item.decorator", {
  // Mounted once per Starred / Recent row: re-render only when the row or the
  // (referentially stable) sibling list changes.
  contextKey: ({ resourceType, resourceId, siblingIds }) => [
    resourceType,
    resourceId,
    siblingIds,
  ],
});

/**
 * One row a plugin adds to the command palette. Structurally a subset of
 * `SearchResult` (`@checkstack/command-common`), which frontend-api cannot
 * import.
 */
export interface PaletteSlotResult {
  id: string;
  type: "entity" | "command" | "setting";
  title: string;
  subtitle?: string;
  iconName?: string;
  category: string;
  /** Route the palette navigates to when the row is chosen. */
  route: string;
}

/** Context of a {@link PaletteResultsSlot} extension. */
export interface PaletteResultsContext {
  /** The text typed into the palette (empty right after opening). */
  query: string;
  /**
   * Report the rows this source contributes for the current query (call it
   * again whenever they change; an empty list clears them). `sourceId` keeps
   * one source from overwriting another.
   */
  onResults: (props: {
    sourceId: string;
    results: PaletteSlotResult[];
  }) => void;
}

/**
 * Headless sources of command palette rows that live on the client (the
 * navigation plugin's Recent items). Mounted only while the palette is open.
 * Rows from a source come first while the query is empty and after the page
 * results once the user types.
 */
export const PaletteResultsSlot = createSlot<PaletteResultsContext>(
  "core.shell.palette.results",
);

/**
 * Small actions at the end of the shell's breadcrumb row (the navigation
 * plugin's star toggle). Read the current page via `usePageContext()`.
 */
export const BreadcrumbActionsSlot = createSlot("core.shell.breadcrumb.actions");

/** Context of an {@link IaLandingStatSlot} extension. */
export interface IaLandingStatContext {
  /** The child route the landing card links to. */
  routeId: string;
}

/** Metadata of an {@link IaLandingStatSlot} extension. */
export interface IaLandingStatMetadata {
  /** Route ids (from `*-common` route definitions) the stat applies to. */
  routeIds: string[];
}

/**
 * A count on a shell landing page card (`/monitors`, `/explore`), e.g.
 * "12 health checks". Contribute one only where a cheap read exists; the
 * filler renders nothing while loading or on error.
 */
export const IaLandingStatSlot = createSlot<
  IaLandingStatContext,
  IaLandingStatMetadata
>("core.shell.landing.stat");

/**
 * Context for user menu item slots.
 * Provides the user's access rules array and authentication info for synchronous checks.
 */
export interface UserMenuItemsContext {
  accessRules: string[];
  hasCredentialAccount: boolean;
}

/**
 * Metadata for user-menu extensions. `priority` orders them ascending (lower
 * first); extensions that omit it default to 0 and keep their registration
 * order. Declare it whenever an extension's position must not depend on plugin
 * load order - e.g. the Help section pins itself above the appearance toggles
 * and About, and Logout pins itself last.
 */
export interface UserMenuItemsMetadata {
  priority?: number;
}

/**
 * The user menu's single item slot, rendered below the profile header and its
 * divider. There is deliberately only ONE: an earlier design had this slot plus
 * a `UserMenuItemsBottomSlot` for a second, divider-separated section, but the
 * top slot was never rendered by anything and every real contribution landed in
 * the bottom one. Order within the menu is expressed by `priority`, not by
 * choosing between two slots.
 */
export const UserMenuItemsSlot = createSlot<
  UserMenuItemsContext,
  UserMenuItemsMetadata
>("core.layout.navbar.user-menu.items");
