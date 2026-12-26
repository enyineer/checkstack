import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router";
import {
  ExtensionComponent,
  ExtensionSlot,
  IaBadgeSlot,
  SidebarTopBandSlot,
  pluginRegistry,
  useRegisteredSettings,
  useSlotExtensions,
  useText,
  type AppRoute,
} from "@checkstack/frontend-api";
import {
  markNavigationSourceFromClick,
  ShellQueries,
} from "@checkstack/frontend-api/host";
import { useGatePrincipal } from "@checkstack/auth-frontend";
import { openSearchPalette } from "@checkstack/command-frontend";
import { IA_SETTINGS, IaNodes, type IaNodeId } from "@checkstack/common";
import {
  IA_GROUP_ORDER,
  effectiveSidebarMode,
  isGroupCollapsed,
  parseGroupCollapseOverrides,
  revealGroupOf,
  revealNeedsAppList,
  revealNeedsDockedList,
  selectActiveNavRouteId,
  selectActiveRoot,
  selectNavGroups,
  selectSidebarRoots,
  showSettingsEntry,
  type GroupCollapseOverrides,
  type NavLike,
  type SidebarMode,
  type SidebarRoot,
} from "./Sidebar.logic";
import {
  AppMark,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  cn,
  HoverFlyout,
  focusRing,
  usePerformance,
  useDisclosure,
  Button,
  touchTargetHeight,
} from "@checkstack/ui";
import { ChevronDown, PanelLeftClose, PanelLeftOpen, Search } from "lucide-react";
import { IaNodeIcon } from "../shell/IaNodeIcon";
import { useActiveSidebarMode } from "./useActiveSidebarMode";
import { useAppRoutes } from "../shell/current-route";
import { useShellNavigation } from "@checkstack/frontend-api";

/** Tag a click on a sidebar link, for opt-in usage reporting. */
const markSidebarClick = (event: React.MouseEvent): void =>
  markNavigationSourceFromClick({ source: "sidebar", target: event.target });

/**
 * Roots the user expanded by hand (`{ [nodeId]: collapsed }`). The active
 * root is always expanded; others stay collapsed unless opened here.
 */
const EXPANDED_KEY = "checkstack.sidebar.expanded.v3";

export type NavRoute = AppRoute & {
  nav: NonNullable<AppRoute["nav"]> & NavLike;
};

/** Listed routes the current user may see (sidebar, landings, settings). */
export function useVisibleNavRoutes(): NavRoute[] {
  const { principal } = useGatePrincipal();
  const routes = useAppRoutes();
  return useMemo(
    () =>
      selectNavGroups({
        routes,
        principal,
        groupOrder: IA_GROUP_ORDER,
      }).flatMap((group) => group.items) as NavRoute[],
    [routes, principal],
  );
}

/** The access-filtered sidebar model (roots + active state). */
function useSidebarModel(): {
  roots: SidebarRoot<NavRoute>[];
  activeRoot: IaNodeId | undefined;
  activeChildId: string | undefined;
} {
  const routes = useAppRoutes();
  const { pathname } = useLocation();
  const tree = pluginRegistry.getIaTree();
  const visibleRoutes = useVisibleNavRoutes();
  const roots = useMemo(
    () => selectSidebarRoots({ visibleRoutes }),
    [visibleRoutes],
  );
  const activeRoot = useMemo(
    () => selectActiveRoot({ pathname, routes, tree }),
    [pathname, routes, tree],
  );
  const activeChildId = useMemo(
    () =>
      selectActiveNavRouteId({
        pathname,
        routes,
        tree,
        visibleNavIds: new Set(visibleRoutes.map((route) => route.id)),
      }),
    [pathname, routes, tree, visibleRoutes],
  );
  return { roots, activeRoot, activeChildId };
}

/** The badge(s) contributed for one level-1 node. */
function NodeBadge({
  node,
  mode,
}: {
  node: IaNodeId;
  mode: SidebarMode;
}): React.ReactElement | null {
  const extensions = useSlotExtensions(IaBadgeSlot).filter(
    (extension) => extension.metadata?.node === node,
  );
  if (extensions.length === 0) return null;
  return (
    <>
      {extensions.map((extension) => (
        <ExtensionComponent
          key={extension.id}
          extension={extension}
          context={{ mode }}
        />
      ))}
    </>
  );
}

function loadExpanded(): GroupCollapseOverrides {
  try {
    return parseGroupCollapseOverrides(
      globalThis.localStorage?.getItem(EXPANDED_KEY),
    );
  } catch {
    return {};
  }
}

function persistExpanded(next: GroupCollapseOverrides): void {
  try {
    globalThis.localStorage?.setItem(EXPANDED_KEY, JSON.stringify(next));
  } catch {
    // localStorage unavailable (private mode) - in-memory state is enough.
  }
}

const rowClass = (active: boolean): string =>
  cn(
    "flex min-h-[34px] items-center gap-2.5 rounded px-2 text-sm",
    touchTargetHeight,
    focusRing,
    active
      ? "bg-inset font-bold text-link"
      : "text-foreground hover:bg-hover",
  );

const childClass = (active: boolean): string =>
  cn(
    "flex min-h-[30px] items-center rounded py-1 pl-9 pr-2 text-sm",
    touchTargetHeight,
    focusRing,
    active
      ? "bg-selection font-bold text-foreground"
      : "text-muted-foreground hover:bg-hover hover:text-foreground",
  );

function Brand({ compact }: { compact: boolean }): React.ReactElement {
  return (
    <Link
      to="/"
      className={cn(
        "flex items-center gap-2.5 rounded px-2 pb-4 pt-0.5 text-base font-bold text-foreground",
        focusRing,
        compact && "justify-center px-0",
      )}
      aria-label={compact ? "Checkstack home" : undefined}
    >
      <AppMark size={compact ? 22 : 20} title="Checkstack" />
      {!compact && <span>Checkstack</span>}
    </Link>
  );
}

interface NavListProps {
  onNavigate?: () => void;
  /** Adds the in-drawer search entry (mobile). */
  mobile?: boolean;
}

/** One level-1 group of the docked list: the landing row, its fold, its children. */
function NavGroup({
  root,
  active,
  activeChildId,
  open,
  onOpenChange,
  onNavigate,
}: {
  root: SidebarRoot<NavRoute>;
  active: boolean;
  activeChildId: string | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNavigate?: () => void;
}): React.ReactElement {
  const { isLowPower } = usePerformance();
  const t = useText();
  const hasChildren = root.children.length > 0;
  // Controlled by the sidebar (it persists the choice), so the trigger's
  // aria-expanded / aria-controls are real and one click is one toggle.
  const { triggerProps, panelProps } = useDisclosure({ open, onOpenChange });
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center">
        <NavLink
          to={root.landing}
          end={root.landing === "/"}
          data-tour={`nav:node:${root.id}`}
          onClick={onNavigate}
          aria-current={active ? "page" : undefined}
          className={cn(rowClass(active), "flex-1")}
        >
          <IaNodeIcon node={root.id} className="shrink-0" />
          <span className="flex-1 truncate">{root.label}</span>
          <NodeBadge node={root.id} mode="docked" />
        </NavLink>
        {hasChildren && (
          <Button
            {...triggerProps}
            variant="ghost"
            size="inline"
            aria-label={`${open ? "Collapse" : "Expand"} ${root.label}`}
            className="ml-0.5 flex h-[34px] w-7 items-center justify-center rounded text-muted-foreground hover:bg-hover"
          >
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5",
                !isLowPower && "transition-transform",
                !open && "-rotate-90",
              )}
              aria-hidden="true"
            />
          </Button>
        )}
      </div>
      {hasChildren && (
        <div {...panelProps} className="pb-1">
          <div className="flex flex-col gap-0.5">
            {root.children.map((child) => (
              <NavLink
                key={child.id}
                to={child.path}
                data-tour={`nav:route:${child.id}`}
                onClick={onNavigate}
                aria-current={child.id === activeChildId ? "page" : undefined}
                className={childClass(child.id === activeChildId)}
              >
                <span className="truncate">{t(child.nav.label)}</span>
              </NavLink>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The docked list: used by the desktop sidebar AND the mobile drawer. Every
 * group with children shows a chevron, the ACTIVE one included. The active
 * group starts open (so the highlighted page is visible) but can be folded;
 * that fold is for the current visit to the group only (navigating to another
 * group and back re-opens it). Other groups keep a persisted choice.
 */
export function DockedNavList({
  onNavigate,
  mobile = false,
}: NavListProps): React.ReactElement {
  const { roots, activeRoot, activeChildId } = useSidebarModel();
  const [overrides, setOverrides] =
    useState<GroupCollapseOverrides>(loadExpanded);
  // The active group's transient fold, tied to the root it was made on.
  const [activeFold, setActiveFold] = useState<
    { root: IaNodeId; folded: boolean } | undefined
  >();
  const allRoots = useMemo(
    () => new Set<string>(roots.map((root) => root.id)),
    [roots],
  );

  // A reveal request (the tour's "Show me where") unfolds the group that holds
  // the entry. Transient: never persisted, the person's own folds are theirs.
  const { reveal } = useShellNavigation();
  const handledNonce = useRef(0);
  useEffect(() => {
    // Once per request: a later change of `roots` must not undo the person's
    // own fold while the request is still active.
    if (!reveal || handledNonce.current === reveal.nonce) return;
    handledNonce.current = reveal.nonce;
    const group = revealGroupOf({ roots, anchor: reveal.anchor });
    if (group === undefined) return;
    if (group === activeRoot) {
      setActiveFold(undefined);
      return;
    }
    setOverrides((previous) =>
      previous[group] === false ? previous : { ...previous, [group]: false },
    );
  }, [reveal, roots, activeRoot]);

  const collapsed = (node: IaNodeId): boolean => {
    if (node === activeRoot) {
      return activeFold?.root === node && activeFold.folded;
    }
    return isGroupCollapsed({
      group: node,
      overrides,
      collapsedByDefault: allRoots,
      activeGroup: activeRoot,
    });
  };

  const setOpen = ({ node, open }: { node: IaNodeId; open: boolean }): void => {
    if (node === activeRoot) {
      setActiveFold({ root: node, folded: !open });
      return;
    }
    const next = { ...overrides, [node]: !open };
    persistExpanded(next);
    setOverrides(next);
  };

  return (
    <nav
      // Inside the sidebar column, which carries `data-nav-column`.
      data-nav-ok="inside the app sidebar column"
      className="flex flex-col gap-0.5"
      aria-label="Main"
      onClickCapture={markSidebarClick}
    >
      {mobile && (
        <Button
          variant="ghost"
          size="inline"
          onClick={() => {
            onNavigate?.();
            openSearchPalette();
          }}
          className={cn(rowClass(false), "mb-2 text-muted-foreground")}
        >
          <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Search...</span>
        </Button>
      )}

      <ExtensionSlot
        slot={SidebarTopBandSlot}
        context={{ mode: "docked", onNavigate }}
      />

      {roots.map((root) => (
        <NavGroup
          key={root.id}
          root={root}
          active={root.id === activeRoot}
          activeChildId={activeChildId}
          open={!collapsed(root.id)}
          onOpenChange={(open) => setOpen({ node: root.id, open })}
          onNavigate={onNavigate}
        />
      ))}
    </nav>
  );
}

/** Whether the caller can open any settings page (see `showSettingsEntry`). */
function useShowSettingsEntry(): boolean {
  const settings = useRegisteredSettings();
  const { principal, loading } = useGatePrincipal();
  return useMemo(
    () =>
      showSettingsEntry({
        pages: settings.pages.map((registration) => registration.descriptor),
        sections: settings.sections.map(
          (registration) => registration.contribution,
        ),
        principal,
        loading,
      }),
    [settings, principal, loading],
  );
}

function SettingsEntry({
  compact,
  onNavigate,
}: {
  compact: boolean;
  onNavigate?: () => void;
}): React.ReactElement | null {
  const t = useText();
  const visible = useShowSettingsEntry();
  const { pathname } = useLocation();
  const active =
    pathname === IA_SETTINGS.landing ||
    pathname.startsWith(`${IA_SETTINGS.landing}/`);
  if (!visible) return null;
  return (
    <NavLink
      to={IA_SETTINGS.landing}
      data-tour="nav:node:settings"
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={
        compact
          ? cn(railItemClass(active), "text-muted-foreground")
          : cn(rowClass(active), !active && "text-muted-foreground")
      }
    >
      <IaNodeIcon node={IaNodes.settings} className="shrink-0" />
      <span className={compact ? "text-xs leading-[14px]" : undefined}>
        {t(IA_SETTINGS.label)}
      </span>
    </NavLink>
  );
}

const railItemClass = (active: boolean): string =>
  cn(
    "relative flex min-h-[52px] w-[76px] flex-col items-center justify-center gap-[3px] rounded text-center",
    focusRing,
    active
      ? "bg-inset font-bold text-link"
      : "text-foreground hover:bg-hover",
  );

/** The 88px rail: icon ABOVE label, never icon-only; children in flyouts. */
function RailNavList(): React.ReactElement {
  const { roots, activeRoot, activeChildId } = useSidebarModel();
  const t = useText();
  return (
    <nav
      data-nav-ok="inside the app sidebar column"
      className="flex flex-col items-center gap-1"
      aria-label="Main, collapsed"
      onClickCapture={markSidebarClick}
    >
      <ExtensionSlot slot={SidebarTopBandSlot} context={{ mode: "rail" }} />
      {roots.map((root) => {
        const active = root.id === activeRoot;
        return (
          <HoverFlyout
            key={root.id}
            ariaLabel={root.label}
            heading={root.label}
            trigger={
              <NavLink
                to={root.landing}
                end={root.landing === "/"}
                data-tour={`nav:node:${root.id}`}
                aria-current={active ? "page" : undefined}
                aria-haspopup={root.children.length > 0 ? "true" : undefined}
                className={railItemClass(active)}
              >
                <IaNodeIcon node={root.id} />
                <span className="text-xs leading-[14px]">{root.label}</span>
                <span className="absolute right-3 top-1.5">
                  <NodeBadge node={root.id} mode="rail" />
                </span>
              </NavLink>
            }
          >
            {root.children.map((child) => (
              <NavLink
                key={child.id}
                to={child.path}
                role="menuitem"
                aria-current={child.id === activeChildId ? "page" : undefined}
                className={cn(
                  "flex min-h-[30px] items-center rounded px-2 text-sm",
                  touchTargetHeight,
                  focusRing,
                  child.id === activeChildId
                    ? "bg-selection font-bold"
                    : "hover:bg-hover",
                )}
              >
                {t(child.nav.label)}
              </NavLink>
            ))}
          </HoverFlyout>
        );
      })}
    </nav>
  );
}

export interface SidebarProps {
  /** Whether the mobile drawer is open. */
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
  /** Desktop presentation: docked list or the 88px labeled rail. */
  mode: SidebarMode;
  onModeChange: (mode: SidebarMode) => void;
}

/**
 * Primary navigation. Desktop: a docked 224px list or an 88px labeled rail
 * (toggle at the bottom, shortcut `[`). Mobile: a drawer with the docked
 * list. Starred / Recent come from `SidebarTopBandSlot`; the six level-1
 * entries come from the IA; the active root lists its children; Settings sits
 * at the bottom.
 */
export function Sidebar(props: SidebarProps): React.ReactElement {
  return (
    // Its counts and lists are not the page's data (see the freshness marker).
    <ShellQueries>
      <SidebarContent {...props} />
    </ShellQueries>
  );
}

function SidebarContent({
  mobileOpen,
  onMobileOpenChange,
  mode: preferredMode,
  onModeChange,
}: SidebarProps): React.ReactElement {
  const t = useText();
  const { extension: activeMode, backTo } = useActiveSidebarMode();
  // A sidebar mode (Settings) always renders docked; the stored docked / rail
  // preference is untouched, so the app sidebar returns as the user left it.
  const { reveal } = useShellNavigation();
  // While the tour shows an entry of the app's own list, that list is there,
  // also on a settings page (whose list has none of these entries).
  const modeExtension = revealNeedsAppList({ anchor: reveal?.anchor })
    ? undefined
    : activeMode;
  const mode = effectiveSidebarMode({
    // The rail keeps children in hover flyouts: revealing one shows the list.
    preference: revealNeedsDockedList({ anchor: reveal?.anchor })
      ? "docked"
      : preferredMode,
    modeActive: modeExtension !== undefined,
  });
  const rail = mode === "rail";
  const toggleLabel = rail ? "Expand sidebar" : "Collapse sidebar to rail";
  return (
    <>
      <aside
        // The persistent app-level navigation column (nav-depth guard): at
        // most two of these may show at once (this one and an editor's
        // section index).
        data-nav-column={modeExtension ? "sidebar-mode" : "app-sidebar"}
        className={cn(
          "relative z-30 hidden shrink-0 flex-col border-r border-border bg-surface py-3.5 md:flex",
          // From md to lg the DOCUMENT scrolls: the sidebar stays put beside
          // it (sticky, one screen tall, scrolling its own list).
          "max-lg:sticky max-lg:top-[env(safe-area-inset-top)] max-lg:h-[calc(100dvh-env(safe-area-inset-top))] max-lg:self-start",
          // The rail must not clip its flyouts, so only the docked list scrolls.
          rail
            ? "w-[88px] items-center overflow-visible px-1.5"
            : "w-56 overflow-y-auto px-2.5",
        )}
      >
        {modeExtension ? (
          <ExtensionComponent
            extension={modeExtension}
            context={{ mode: "docked", backTo }}
          />
        ) : (
          <>
            <Brand compact={rail} />
            {rail ? <RailNavList /> : <DockedNavList />}
            <div className="min-h-5 flex-1" />
            <div className={cn("flex flex-col gap-0.5", rail && "items-center")}>
              <SettingsEntry compact={rail} />
              <Button
                variant="ghost"
                size="inline"
                onClick={() => onModeChange(rail ? "docked" : "rail")}
                title={`${toggleLabel} ([)`}
                aria-label={toggleLabel}
                className={cn(
                  rail ? railItemClass(false) : cn(rowClass(false), "justify-start"),
                  "text-muted-foreground",
                )}
              >
                {rail ? (
                  <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
                )}
                <span className={rail ? "text-xs leading-[14px]" : undefined}>
                  {rail ? "Expand" : "Collapse"}
                </span>
              </Button>
            </div>
          </>
        )}
      </aside>

      <Sheet open={mobileOpen} onOpenChange={onMobileOpenChange}>
        <SheetContent className="flex flex-col overflow-y-auto p-0">
          <SheetHeader className="border-b border-border px-4 py-3">
            <SheetTitle className="text-base">
              {t(modeExtension?.metadata?.label ?? "Navigation")}
            </SheetTitle>
          </SheetHeader>
          <div className="flex flex-1 flex-col p-2.5">
            {modeExtension ? (
              <ExtensionComponent
                extension={modeExtension}
                context={{
                  mode: "drawer",
                  backTo,
                  onNavigate: () => onMobileOpenChange(false),
                }}
              />
            ) : (
              <>
                <DockedNavList
                  mobile
                  onNavigate={() => onMobileOpenChange(false)}
                />
                <div className="min-h-5 flex-1" />
                <SettingsEntry
                  compact={false}
                  onNavigate={() => onMobileOpenChange(false)}
                />
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
