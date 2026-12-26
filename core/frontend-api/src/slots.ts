import { corePlugin, declaredId, type DeclaringPlugin } from "@checkstack/common";
import type React from "react";
import type { Signal } from "@checkstack/signal-common";
import type {
  AccessRule,
  Gate,
  IaNodeId,
  IconName,
  StatusKind,
  Text,
} from "@checkstack/common";

/**
 * The ONE ordering vocabulary of every slot. Slot metadata that positions its
 * fillers extends this (`interface FooMetadata extends SlotOrdering`).
 *
 * `order` sorts ascending: LOWER comes FIRST, an omitted `order` is `0`. The
 * registry applies it to every slot: fillers are sorted by `order`, then by
 * plugin id, then by extension id, so the order never depends on which plugin
 * finished loading first. A slot that wants a fixed position for one of its
 * fillers documents the `order` values it reserves.
 *
 * Because every field of `SlotOrdering` is optional, a slot typed with it lets
 * its fillers omit `metadata` entirely, and a field added later to a slot's
 * metadata type (as long as it is optional) never breaks an existing filler.
 */
export interface SlotOrdering {
  /** Position among the slot's fillers (lower first, default `0`). */
  order?: number;
}

/**
 * Metadata of a slot whose fillers are drawn as a section or card with a
 * heading: the shell renders `title` above the filler. A filler that is offered
 * in a list, a menu or a tab bar has a `label` instead.
 */
export interface SlotHeading {
  title: Text;
}

/**
 * A type-safe slot definition that can be exported from plugin common packages.
 *
 * @typeParam TContext  - Props passed to every extension component at render time.
 * @typeParam TMetadata - Static descriptor each extension declares at registration time
 *                        (e.g. label, icon, ordering, access rules). `createSlot`
 *                        defaults it to {@link SlotOrdering} (every filler may set
 *                        `order`); pass `undefined` for a slot that must never
 *                        carry metadata.
 */
export interface SlotDefinition<TContext = undefined, TMetadata = undefined> {
  /**
   * Unique slot identifier: `<pluginId>.<area>[.<name>]` for a slot owned by a
   * plugin (`catalog.system-tabs`), `core.<area>[.<name>]` for a slot owned by
   * the app shell (`core.shell.right-panel`). Lowercase kebab-case segments
   * separated by dots. The id is permanent: it keys every filler a plugin has
   * built against the slot.
   */
  readonly id: string;
  /**
   * Per-row slots only: the values that decide whether a filler must re-render
   * (see {@link CreateSlotInput.contextKey}). Declared as a method so slots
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
 * // Render-only slot: metadata defaults to `SlotOrdering` (`order?: number`),
 * // so fillers may omit it and `order` can be set per filler.
 * export const MyPanelSlot = createSlot<{ systemId: string }>({
 *   plugin: pluginMetadata,
 *   id: "panel", // -> "my-plugin.panel"
 * });
 *
 * @example
 * // Slot whose extensions declare metadata at registration time
 * interface InfrastructureTabMetadata extends SlotOrdering {
 *   label: Text;
 *   icon: React.ComponentType<{ className?: string }>;
 *   // A serializable Gate, never a bare AccessRule (see CreateSlotArgs).
 *   gate: Gate;
 * }
 * export const InfrastructureTabsSlot = createSlot<
 *   { canUpdate: boolean },
 *   InfrastructureTabMetadata
 * >({ plugin: pluginMetadata, id: "infrastructure-tabs" });
 */
export function createSlot<TContext = undefined, TMetadata = SlotOrdering>(
  ...args: CreateSlotArgs<TContext, TMetadata>
): SlotDefinition<TContext, TMetadata>;
export function createSlot<TContext, TMetadata>({
  plugin,
  id,
  contextKey,
}: CreateSlotInput<TContext>): SlotDefinition<TContext, TMetadata> {
  return {
    id: declaredId({ plugin, id, what: "createSlot" }),
    ...(contextKey ? { contextKey } : {}),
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
    : [Extract<keyof NonNullable<TContext>, ReservedContextKey>] extends [never]
      ? [input: CreateSlotInput<TContext>]
      : [
          slotContextError: "Slot context must not declare `key` or `ref`: a filler receives the context as React props and React reserves both",
          never,
        ];

/**
 * Context keys a slot may not declare. A filler is rendered with the slot's
 * context spread as its props, and React consumes `key` and `ref` before the
 * component sees them, so a context field with either name would silently
 * vanish.
 */
export type ReservedContextKey = "key" | "ref";

/** What {@link createSlot} takes. */
export interface CreateSlotInput<TContext> {
  /** The plugin that owns the slot (its `pluginMetadata`). */
  plugin: DeclaringPlugin;
  /**
   * The local id: lowercase kebab-case segments separated by dots
   * (`"system-tabs"` -> `catalog.system-tabs`).
   */
  id: string;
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
   * createSlot<{ system: System; resolvedStatus?: StatusKind }>({
   *   plugin: pluginMetadata,
   *   id: "system-state-badges",
   *   contextKey: ({ system, resolvedStatus }) => [system.id, String(system.updatedAt), resolvedStatus],
   * });
   */
  contextKey?: (context: TContext) => readonly unknown[];
}

/**
 * A section of the dashboards plugin's widget picker and the stacked fallback
 * of Home. `title` and `description` in the metadata name it.
 *
 * Extensions declare an `order` in their metadata; the slot
 * renders them sorted ascending (lower = first). Unspecified order
 * defaults to 0. This lets plugins position their dashboard contributions
 * relative to the platform-owned sections without a fixed slot per position.
 */
export const DashboardSlot = createSlot<undefined, DashboardSectionMetadata>({ plugin: corePlugin, id: "dashboard.widget" });

/**
 * Metadata of a {@link DashboardSlot} section. Besides its position, a section
 * may describe itself so it can be offered as a **widget** on configurable
 * (home) dashboards: `title` and `description` label it in the widget picker,
 * `icon` decorates the picker tile, and `defaultSize` is its initial grid size
 * (24 columns wide, 30px rows). Every field is optional; a section without a
 * title is not placeable: a name is required.
 */
export interface DashboardSectionMetadata extends SlotOrdering, SlotHeading {
  description?: Text;
  icon?: React.ComponentType<{ className?: string }>;
  defaultSize?: { w: number; h: number };
}

/** Metadata of a {@link HomeSectionSlot} extension. */
export interface HomeSectionMetadata extends SlotOrdering, SlotHeading {
  /** Stable section id, lowercase, e.g. `triage` or `pinned-dashboards`. */
  id: string;
  /** `order`: position within the band (lower first). Triage is `0`; leave room between sections. */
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
  /** Lower band only: may the user hide it. Default `true`. */
  hideable?: boolean;
  /** pageTitle: eager loading frame. */
  fallback?: React.ComponentType;
}

/** Context of a {@link HomeSectionSlot} filler. */
export interface HomeSectionContext {
  /** Folded to its header (a collapsible `SectionCard`). Never true in the top band. */
  collapsed: boolean;
  /** Fold or unfold the section; the user's choice sticks. Stable. */
  setCollapsed: (collapsed: boolean) => void;
}

/**
 * A section of the home page (`/`), in the top band (always shown, stacked by
 * `order`) or the lower band (`band: "lower"`: folded while Home is red,
 * hideable). Triage is the top band (`triage`, order 0). With no section,
 * `/` renders the {@link DashboardSlot} sections.
 */
export const HomeSectionSlot = createSlot<
  HomeSectionContext,
  HomeSectionMetadata
>({ plugin: corePlugin, id: "home.section" });

/** Warning chips in the verdict bar (such as "1,204 jobs waiting"). */
export const HomeVerdictWarningSlot = createSlot<undefined, SlotOrdering>({ plugin: corePlugin, id: "home.verdict-warning" });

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
export const AppStatusSlot = createSlot<AppStatusSlotContext>({ plugin: corePlugin, id: "shell.app-status" });

/**
 * Headless components mounted ONCE by the app shell (synchronizers, guards,
 * registrars). They render nothing visible. Use this instead of hiding a
 * headless component inside a visible slot. Also mounted in kiosk mode.
 */
export const ShellHeadlessSlot = createSlot({ plugin: corePlugin, id: "shell.headless" });

/** Metadata of a {@link ForeignSignalsSlot} extension. */
export interface ForeignSignalsMetadata extends SlotOrdering {
  /** Signals owned by ANOTHER plugin that must also invalidate the contributor's queries. */
  signals: readonly Signal<unknown>[];
}

/**
 * Opt-in to another plugin's realtime signals. The shell invalidates a signal's
 * OWNING plugin's react-query cache automatically; a plugin whose queries embed
 * another plugin's data (the dependency map embeds system status) contributes
 * here so those signals also invalidate ITS cache (`[[<contributing plugin id>]]`).
 * Metadata-only; use it ONLY for genuine cross-plugin reactivity, never for the
 * plugin's own signals.
 *
 * ```ts
 * ext.metadata(ForeignSignalsSlot, {
 *   id: "foreign-signals",
 *   metadata: { signals: [SYSTEM_STATUS_CHANGED] },
 * })
 * ```
 */
export const ForeignSignalsSlot = createSlot<undefined, ForeignSignalsMetadata>({ plugin: corePlugin, id: "signals.foreign" });

/**
 * Global banners rendered above the whole app chrome (announcements, a
 * maintenance-mode notice, a license warning). The shell mounts every filler in
 * `order`; a filler renders nothing when it has nothing to say. The shell
 * imports no plugin: the owner of a banner contributes it here.
 */
export const AppBannerSlot = createSlot<undefined, SlotOrdering>({ plugin: corePlugin, id: "shell.banner" });

/** The top bar's search entry (the command palette trigger). */
export const TopBarSearchSlot = createSlot<undefined, SlotOrdering>({ plugin: corePlugin, id: "shell.topbar.search" });

/** Metadata of a {@link TopBarScopeSlot} extension. */
export interface TopBarScopeMetadata extends SlotOrdering {
  /**
   * Which global scope control the extension renders (`"environment"` is the
   * one the shell's `scope.environment` route flag toggles). Open on purpose: a
   * plugin may contribute another control kind (a region picker), and the shell
   * renders every filler in `order`.
   */
  kind: string;
}

/**
 * Global scope controls the shell cannot own because a domain plugin owns the
 * data (the environment picker is contributed by the catalog plugin). Shown on
 * every app page whose route declares `scope: { environment: true }`.
 */
export const TopBarScopeSlot = createSlot<undefined, TopBarScopeMetadata>({ plugin: corePlugin, id: "shell.topbar.scope" });

/** Metadata of a {@link TopBarActionsSlot} extension. */
export interface TopBarActionsMetadata extends SlotOrdering {
  /**
   * Fixed position group, left to right: notifications, then account. `order`
   * sorts within the group (lower first, default 0).
   */
  position: "notifications" | "account";
}

/** Right-hand top bar actions: notification bell and account menu. */
export const TopBarActionsSlot = createSlot<undefined, TopBarActionsMetadata>({ plugin: corePlugin, id: "shell.topbar.actions" });

/**
 * Content rendered at the top of Home (`/`), right under the page title and
 * above the rest of the page. Used for one-time, dismissable cards such as the
 * welcome tour. A filler renders nothing when it has nothing to say. The
 * section that renders Home's title (`pageTitle` in
 * {@link HomeSectionMetadata}) mounts it; otherwise the shell does.
 */
export const HomeTopSlot = createSlot<undefined, SlotOrdering>({ plugin: corePlugin, id: "home.top" });

/** Metadata of a {@link ShellRightPanelSlot} extension. */
export interface ShellRightPanelMetadata extends SlotOrdering {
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
  /**
   * How the panel presents itself on a narrow screen. `"sheet"` (default)
   * is a modal sheet below `md` that covers the page: right for a panel that
   * is a full task of its own (the Assistant). `"bottom-dock"` is a NON-modal
   * card docked to the bottom edge below `lg` with no backdrop, so the page
   * stays visible and usable while the panel is open: right for a panel that
   * talks ABOUT the page (the tour). A bottom-dock panel can be collapsed to
   * one compact row (see {@link ShellRightPanelContext.collapsed}).
   */
  mobilePresentation?: ShellPanelMobilePresentation;
}

/** See {@link ShellRightPanelMetadata.mobilePresentation}. */
export type ShellPanelMobilePresentation = "sheet" | "bottom-dock";

/** The presentation a panel gets when it declares none. */
export const DEFAULT_PANEL_MOBILE_PRESENTATION: ShellPanelMobilePresentation =
  "sheet";

/** The effective narrow-screen presentation of a panel's metadata. */
export function resolveMobilePresentation({
  metadata,
}: {
  metadata: Pick<ShellRightPanelMetadata, "mobilePresentation"> | undefined;
}): ShellPanelMobilePresentation {
  return metadata?.mobilePresentation ?? DEFAULT_PANEL_MOBILE_PRESENTATION;
}

/**
 * On the element that scrolls a right-hand panel's content, so a panel can
 * start a new view at its top: `root.closest(`[${PANEL_SCROLL_ATTRIBUTE}]`)`.
 */
export const PANEL_SCROLL_ATTRIBUTE = "data-panel-scroll";

/** Context of a {@link ShellRightPanelSlot} extension. */
export interface ShellRightPanelContext {
  /** Close the panel. */
  onClose: () => void;
  /**
   * How the shell currently shows the panel: `"docked"` (a column beside the
   * page), `"sheet"` (modal, over the page) or `"bottom-dock"` (non-modal, at
   * the bottom edge).
   */
  presentation: "docked" | "sheet" | "bottom-dock";
  /**
   * Whether a `"bottom-dock"` panel is collapsed to one compact row. The panel
   * stays mounted either way (its state survives); while collapsed it should
   * render only a one-line summary. Always false for the other presentations.
   */
  collapsed: boolean;
  /** Collapse or expand a `"bottom-dock"` panel (no-op elsewhere). */
  setCollapsed: (collapsed: boolean) => void;
}

/**
 * Page-aware right-hand panels (the Assistant). The shell renders a toggle in
 * the top bar for each registered panel and mounts the open one as a right
 * column (a sheet on small screens).
 */
export const ShellRightPanelSlot = createSlot<
  ShellRightPanelContext,
  ShellRightPanelMetadata
>({ plugin: corePlugin, id: "shell.right-panel" });

/** Context of a {@link SidebarTopBandSlot} extension. */
export interface SidebarTopBandContext {
  /** `docked` shows full rows; `rail` shows one compact item with a flyout. */
  mode: "docked" | "rail";
  /** Called after an entry was clicked (closes the mobile drawer). */
  onNavigate?: () => void;
}

/** Metadata of a {@link SidebarTopBandSlot} extension. */
export type SidebarTopBandMetadata = SlotOrdering;

/** The band above the level-1 sidebar entries (Starred and Recent). */
export const SidebarTopBandSlot = createSlot<
  SidebarTopBandContext,
  SidebarTopBandMetadata
>({ plugin: corePlugin, id: "shell.sidebar.top" });

/** Context of a {@link SidebarModeSlot} extension. */
export interface SidebarModeContext {
  /**
   * `docked`: the 224px desktop column (a mode filler is never rendered as
   * the 88px rail: its list needs labels, so the shell widens the rail to
   * docked while the mode is active). `drawer`: inside the mobile drawer.
   */
  mode: "docked" | "drawer";
  /** Called after an entry was clicked (closes the mobile drawer). */
  onNavigate?: () => void;
  /**
   * Where the "Back to app" link goes: the last location outside the mode's
   * path prefix (the shell tracks it), falling back to Home.
   */
  backTo: string;
}

/** Metadata of a {@link SidebarModeSlot} extension. */
export interface SidebarModeMetadata extends SlotOrdering {
  /**
   * The URL prefix the mode owns (e.g. `/settings`): the path itself and
   * everything under it. While the location is inside it, the shell renders
   * this filler INSTEAD of the app sidebar's level-1 list.
   */
  pathPrefix: string;
  /** Accessible name of the mode's navigation (drawer title). */
  label: Text;
}

/**
 * A sidebar MODE: a section of the app (Settings) that replaces the app
 * sidebar's contents with its own navigation, like the Settings of Linear or
 * GitHub. The owning plugin fills the slot; the shell resolves the mode from
 * the URL and never imports the plugin. The filler renders its own "Back to
 * app" link at the top (using `backTo`) and its list below; the shell keeps
 * the column chrome (width, scroll, drawer).
 */
export const SidebarModeSlot = createSlot<
  SidebarModeContext,
  SidebarModeMetadata
>({ plugin: corePlugin, id: "shell.sidebar.mode" });

/** Context of an {@link IaBadgeSlot} extension. */
export interface IaBadgeContext {
  /** `docked`: a count; `rail`: a small mark with an aria label. */
  mode: "docked" | "rail";
}

/** Metadata of an {@link IaBadgeSlot} extension. */
export interface IaBadgeMetadata extends SlotOrdering {
  /** The level-1 IA node the badge decorates. */
  node: IaNodeId;
}

/**
 * A live badge on a level-1 sidebar entry (e.g. open incidents). The filler
 * renders nothing when there is nothing to report.
 */
export const IaBadgeSlot = createSlot<IaBadgeContext, IaBadgeMetadata>({ plugin: corePlugin, id: "shell.ia-badge" });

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
export interface NavItemDecoratorMetadata extends SlotOrdering {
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
>({
  plugin: corePlugin,
  id: "shell.nav-item.decorator",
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
 * import; the palette resolves its {@link Text} fields before merging the rows
 * with the backend results. `type` stays the closed
 * `entity | command | setting` triple on purpose: each is a distinct palette
 * behavior (navigate, run, deep-link), not a vocabulary a plugin extends.
 */
export interface PaletteSlotResult {
  id: string;
  type: "entity" | "command" | "setting";
  title: Text;
  subtitle?: Text;
  iconName?: IconName;
  category: Text;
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
 * results once the user types; sources are mounted in `order`.
 */
export const PaletteResultsSlot = createSlot<PaletteResultsContext, SlotOrdering>({ plugin: corePlugin, id: "shell.palette.results" });

/**
 * Small actions every page offers, in its title row before the "..." menu (the
 * navigation plugin's star toggle). `PageLayout` draws it once the page has
 * content. Read the current page via `usePageContext()`.
 */
export const PageActionsSlot = createSlot<undefined, SlotOrdering>({ plugin: corePlugin, id: "page.actions" });

/** Context of an {@link IaLandingStatSlot} extension. */
export interface IaLandingStatContext {
  /** The child route the landing card links to. */
  routeId: string;
}

/** Metadata of an {@link IaLandingStatSlot} extension. */
export interface IaLandingStatMetadata extends SlotOrdering {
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
>({ plugin: corePlugin, id: "shell.landing.stat" });

/**
 * Context for user menu item slots. The menu only renders for a signed-in
 * user, so `userId` is always set. A filler that must hide itself for some
 * callers declares `reads` on its extension (a contract procedure, evaluated
 * team-aware by the host) or calls `accessApi.useGateAccess`; the context
 * deliberately carries no raw access-rule list (a bare rule id cannot express
 * a team grant) and no knowledge of any sign-in strategy.
 */
export interface UserMenuItemsContext {
  /** Id of the signed-in user. */
  userId: string;
}

/**
 * Metadata for user-menu extensions. `order` positions them ascending (lower
 * first); extensions that omit it default to 0, then sort by plugin id and
 * extension id. Declare it whenever an extension's position must not depend on
 * the other plugins installed - e.g. the Help section pins itself above the
 * appearance toggles and About, and Logout pins itself last.
 */
export type UserMenuItemsMetadata = SlotOrdering;

/**
 * The user menu's single item slot, rendered below the profile header and its
 * divider. Order within the menu is expressed by `order`.
 */
export const UserMenuItemsSlot = createSlot<
  UserMenuItemsContext,
  UserMenuItemsMetadata
>({ plugin: corePlugin, id: "shell.user-menu.items" });
