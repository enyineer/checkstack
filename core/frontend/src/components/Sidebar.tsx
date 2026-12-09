import React, { useMemo, useState } from "react";
import { Link, NavLink, useLocation } from "react-router";
import {
  ExtensionComponent,
  ExtensionSlot,
  IaBadgeSlot,
  markNavigationSourceFromClick,
  SidebarTopBandSlot,
  pluginRegistry,
  useRegisteredSettings,
  useSlotExtensions,
  type AppRoute,
} from "@checkstack/frontend-api";
import { useAccessRules, useManageableTypes } from "@checkstack/auth-frontend";
import { openSearchPalette } from "@checkstack/command-frontend";
import { IA_SETTINGS, IaNodes, type IaNodeId } from "@checkstack/common";
import {
  IA_GROUP_ORDER,
  isGroupCollapsed,
  parseGroupCollapseOverrides,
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
  focusRing,
  usePerformance,
} from "@checkstack/ui";
import { ChevronDown, PanelLeftClose, PanelLeftOpen, Search } from "lucide-react";
import { IaNodeIcon } from "../shell/IaNodeIcon";
import { useAppRoutes } from "../shell/current-route";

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
  const { accessRules, isAuthenticated, isInAnyTeam, managesAnyTeam } =
    useAccessRules();
  const { types: manageableTypeList } = useManageableTypes();
  const routes = useAppRoutes();
  return useMemo(
    () =>
      selectNavGroups({
        routes,
        accessRules,
        isAuthenticated,
        groupOrder: IA_GROUP_ORDER,
        manageableTypes: new Set(manageableTypeList),
        isInAnyTeam,
        managesAnyTeam,
      }).flatMap((group) => group.items) as NavRoute[],
    [
      routes,
      accessRules,
      isAuthenticated,
      manageableTypeList,
      isInAnyTeam,
      managesAnyTeam,
    ],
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
    focusRing,
    active
      ? "bg-inset font-bold text-link"
      : "text-foreground hover:bg-hover",
  );

const childClass = (active: boolean): string =>
  cn(
    "flex min-h-[30px] items-center rounded py-1 pl-9 pr-2 text-sm",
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

/** The docked list: used by the desktop sidebar AND the mobile drawer. */
function DockedNavList({ onNavigate, mobile = false }: NavListProps): React.ReactElement {
  const { isLowPower } = usePerformance();
  const { roots, activeRoot, activeChildId } = useSidebarModel();
  const [overrides, setOverrides] =
    useState<GroupCollapseOverrides>(loadExpanded);
  const allRoots = useMemo(
    () => new Set<string>(roots.map((root) => root.id)),
    [roots],
  );

  const collapsed = (node: IaNodeId): boolean =>
    isGroupCollapsed({
      group: node,
      overrides: node === activeRoot ? {} : overrides,
      collapsedByDefault: allRoots,
      activeGroup: activeRoot,
    });

  const toggle = (node: IaNodeId): void => {
    const next = { ...overrides, [node]: !collapsed(node) };
    persistExpanded(next);
    setOverrides(next);
  };

  return (
    <nav
      className="flex flex-col gap-0.5"
      aria-label="Main"
      onClickCapture={markSidebarClick}
    >
      {mobile && (
        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            openSearchPalette();
          }}
          className={cn(rowClass(false), "mb-2 text-muted-foreground")}
        >
          <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Search...</span>
        </button>
      )}

      <ExtensionSlot
        slot={SidebarTopBandSlot}
        context={{ mode: "docked", onNavigate }}
      />

      {roots.map((root) => {
        const active = root.id === activeRoot;
        const open = root.children.length > 0 && !collapsed(root.id);
        return (
          <div key={root.id} className="flex flex-col gap-0.5">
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
              {root.children.length > 0 && root.id !== activeRoot && (
                <button
                  type="button"
                  onClick={() => toggle(root.id)}
                  aria-expanded={open}
                  aria-label={`${open ? "Collapse" : "Expand"} ${root.label}`}
                  className={cn(
                    "ml-0.5 flex h-[34px] w-7 items-center justify-center rounded text-muted-foreground hover:bg-hover",
                    focusRing,
                  )}
                >
                  <ChevronDown
                    className={cn(
                      "h-3.5 w-3.5",
                      !isLowPower && "transition-transform",
                      !open && "-rotate-90",
                    )}
                    aria-hidden="true"
                  />
                </button>
              )}
            </div>
            {open && (
              <div className="flex flex-col gap-0.5 pb-1">
                {root.children.map((child) => (
                  <NavLink
                    key={child.id}
                    to={child.path}
                    data-tour={`nav:route:${child.id}`}
                    onClick={onNavigate}
                    aria-current={child.id === activeChildId ? "page" : undefined}
                    className={childClass(child.id === activeChildId)}
                  >
                    <span className="truncate">{child.nav.label}</span>
                  </NavLink>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

/** Whether the caller can open any settings page (see `showSettingsEntry`). */
function useShowSettingsEntry(): boolean {
  const settings = useRegisteredSettings();
  const { accessRules, isAuthenticated, isInAnyTeam, managesAnyTeam, loading } =
    useAccessRules();
  const { types, loading: typesLoading } = useManageableTypes();
  return useMemo(
    () =>
      showSettingsEntry({
        pages: settings.pages.map((registration) => registration.descriptor),
        sections: settings.sections.map(
          (registration) => registration.contribution,
        ),
        principal: {
          accessRules,
          isAuthenticated,
          isInAnyTeam,
          managesAnyTeam,
          manageableTypes: new Set(types),
        },
        loading: loading || (isAuthenticated && typesLoading),
      }),
    [
      settings,
      accessRules,
      isAuthenticated,
      isInAnyTeam,
      managesAnyTeam,
      types,
      loading,
      typesLoading,
    ],
  );
}

function SettingsEntry({
  compact,
  onNavigate,
}: {
  compact: boolean;
  onNavigate?: () => void;
}): React.ReactElement | null {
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
      <span className={compact ? "text-[11px] leading-[14px]" : undefined}>
        {IA_SETTINGS.label}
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
  return (
    <nav
      className="flex flex-col items-center gap-1"
      aria-label="Main, collapsed"
      onClickCapture={markSidebarClick}
    >
      <ExtensionSlot slot={SidebarTopBandSlot} context={{ mode: "rail" }} />
      {roots.map((root) => {
        const active = root.id === activeRoot;
        return (
          <div key={root.id} className="group relative">
            <NavLink
              to={root.landing}
              end={root.landing === "/"}
              data-tour={`nav:node:${root.id}`}
              aria-current={active ? "page" : undefined}
              aria-haspopup={root.children.length > 0 ? "true" : undefined}
              className={railItemClass(active)}
            >
              <IaNodeIcon node={root.id} />
              <span className="text-[11px] leading-[14px]">{root.label}</span>
              <span className="absolute right-3 top-1.5">
                <NodeBadge node={root.id} mode="rail" />
              </span>
            </NavLink>
            {root.children.length > 0 && (
              // Flyout: opens on hover or keyboard focus within the item.
              <div
                role="menu"
                aria-label={root.label}
                className="absolute left-full top-0 z-50 ml-1 hidden min-w-[200px] flex-col gap-0.5 rounded-lg border border-border bg-surface p-1.5 shadow-float group-focus-within:flex group-hover:flex"
              >
                <div className="px-2 pb-1 pt-0.5 text-xs text-muted-foreground">
                  {root.label}
                </div>
                {root.children.map((child) => (
                  <NavLink
                    key={child.id}
                    to={child.path}
                    role="menuitem"
                    aria-current={child.id === activeChildId ? "page" : undefined}
                    className={cn(
                      "flex min-h-[30px] items-center rounded px-2 text-sm",
                      focusRing,
                      child.id === activeChildId
                        ? "bg-selection font-bold"
                        : "hover:bg-hover",
                    )}
                  >
                    {child.nav.label}
                  </NavLink>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

export interface SidebarProps {
  /** Whether the mobile drawer is open. */
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
  /** Desktop presentation: docked list or the 88px labelled rail. */
  mode: SidebarMode;
  onModeChange: (mode: SidebarMode) => void;
}

/**
 * Primary navigation. Desktop: a docked 224px list or an 88px labelled rail
 * (toggle at the bottom, shortcut `[`). Mobile: a drawer with the docked
 * list. Starred / Recent come from `SidebarTopBandSlot`; the six level-1
 * entries come from the IA; the active root lists its children; Settings sits
 * at the bottom.
 */
export function Sidebar({
  mobileOpen,
  onMobileOpenChange,
  mode,
  onModeChange,
}: SidebarProps): React.ReactElement {
  const rail = mode === "rail";
  const toggleLabel = rail ? "Expand sidebar" : "Collapse sidebar to rail";
  return (
    <>
      <aside
        className={cn(
          "relative z-30 hidden shrink-0 flex-col border-r border-border bg-surface py-3.5 md:flex",
          // The rail must not clip its flyouts, so only the docked list scrolls.
          rail
            ? "w-[88px] items-center overflow-visible px-1.5"
            : "w-56 overflow-y-auto px-2.5",
        )}
      >
        <Brand compact={rail} />
        {rail ? <RailNavList /> : <DockedNavList />}
        <div className="min-h-5 flex-1" />
        <div className={cn("flex flex-col gap-0.5", rail && "items-center")}>
          <SettingsEntry compact={rail} />
          <button
            type="button"
            onClick={() => onModeChange(rail ? "docked" : "rail")}
            title={`${toggleLabel} ([)`}
            aria-label={toggleLabel}
            className={cn(
              rail ? railItemClass(false) : rowClass(false),
              "text-muted-foreground",
            )}
          >
            {rail ? (
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            )}
            <span className={rail ? "text-[11px] leading-[14px]" : undefined}>
              {rail ? "Expand" : "Collapse"}
            </span>
          </button>
        </div>
      </aside>

      <Sheet open={mobileOpen} onOpenChange={onMobileOpenChange}>
        <SheetContent className="flex flex-col overflow-y-auto p-0">
          <SheetHeader className="border-b border-border px-4 py-3">
            <SheetTitle className="text-base">Navigation</SheetTitle>
          </SheetHeader>
          <div className="flex flex-1 flex-col p-2.5">
            <DockedNavList mobile onNavigate={() => onMobileOpenChange(false)} />
            <div className="min-h-5 flex-1" />
            <SettingsEntry
              compact={false}
              onNavigate={() => onMobileOpenChange(false)}
            />
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
