import React, { useMemo, useState } from "react";
import { NavLink, useLocation } from "react-router";
import { pluginRegistry, type AppRoute } from "@checkstack/frontend-api";
import { useAccessRules, useManageableTypes } from "@checkstack/auth-frontend";
import { openSearchPalette } from "@checkstack/command-frontend";
import {
  APP_DOC_SLUGS,
  IA_LEVEL1,
  IaNodes,
  docsPath,
  iaNodeLabel,
  isIaNodeId,
} from "@checkstack/common";
import {
  IA_GROUP_ORDER,
  isGroupCollapsed,
  parseGroupCollapseOverrides,
  selectActiveNavRouteId,
  selectNavGroups,
  type GroupCollapseOverrides,
} from "./Sidebar.logic";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  cn,
  usePerformance,
} from "@checkstack/ui";
import {
  LayoutDashboard,
  ChevronDown,
  ChevronsDownUp,
  BookOpen,
  ExternalLink,
  Search,
} from "lucide-react";

/**
 * Persisted per-group collapse choices (`{ [group]: collapsed }`). Versioned key:
 * groups are now IA node ids; the earlier formats referred to the old section
 * names, so they are intentionally not migrated.
 */
const GROUP_STATE_KEY = "checkstack.sidebar.groupState.v3";

/**
 * Admin-only sections start collapsed until the user expands them, so the
 * everyday sections are what a first-time user sees. A collapsed section still
 * expands automatically while one of its pages is open.
 */
const COLLAPSED_BY_DEFAULT: ReadonlySet<string> = new Set([
  IaNodes.settingsPlatform,
]);

/** Heading of a sidebar group: the IA node's label ("Settings: Platform"). */
function groupLabel(group: string): string {
  if (!isIaNodeId(group)) return group;
  const label = iaNodeLabel(group);
  return group.startsWith(`${IaNodes.settings}.`) ? `Settings: ${label}` : label;
}

const HOME_LABEL =
  IA_LEVEL1.find((node) => node.id === IaNodes.home)?.label ?? "Home";

type NavRoute = AppRoute & { nav: NonNullable<AppRoute["nav"]> };

interface NavGroup {
  group: string;
  items: NavRoute[];
  /** Single-entry group rendered flat (no header); see Sidebar.logic. */
  flat: boolean;
}

/** Build the access-filtered, grouped, ordered nav model from the route registry. */
function useNavGroups(): NavGroup[] {
  const { accessRules, isAuthenticated, isInAnyTeam } = useAccessRules();
  // Team-derived capability set: lets management entries (incidents, catalog
  // management, etc.) appear for a team-scoped user who holds no global rule but
  // whose team can create/manage the type. Global-rule users don't need it.
  const { types: manageableTypeList } = useManageableTypes();

  // getAllRoutes() is memoized per registry version; plugin load/unload
  // triggers an App re-render so this stays current.
  const routes = pluginRegistry.getAllRoutes();

  // Pure filtering/grouping (unit-tested in Sidebar.logic.test.ts): access +
  // isVisible gating, with empty groups dropped.
  return useMemo(
    () =>
      selectNavGroups({
        routes,
        accessRules,
        isAuthenticated,
        groupOrder: IA_GROUP_ORDER,
        manageableTypes: new Set(manageableTypeList),
        isInAnyTeam,
      }) as NavGroup[],
    [routes, accessRules, isAuthenticated, manageableTypeList, isInAnyTeam],
  );
}

function loadGroupOverrides(): GroupCollapseOverrides {
  try {
    return parseGroupCollapseOverrides(
      globalThis.localStorage?.getItem(GROUP_STATE_KEY),
    );
  } catch {
    return {};
  }
}

function persistGroupOverrides(next: GroupCollapseOverrides): void {
  try {
    globalThis.localStorage?.setItem(GROUP_STATE_KEY, JSON.stringify(next));
  } catch {
    // localStorage unavailable (private mode) - in-memory state is enough.
  }
}

function navItemClass(isActive: boolean): string {
  return cn(
    "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
    isActive
      ? "bg-primary/10 text-primary font-medium"
      : "text-muted-foreground hover:bg-surface-2 hover:text-foreground",
  );
}

interface NavLeafProps {
  route: NavRoute;
  /** The single highlighted entry's route id (by IA), see Sidebar.logic. */
  activeId: string | undefined;
  onNavigate?: () => void;
}

/** A single in-app nav link. Shared by flat groups and grouped sections. */
function NavLeaf({ route, activeId, onNavigate }: NavLeafProps): React.ReactElement {
  const Icon = route.nav.icon;
  const active = route.id === activeId;
  return (
    <NavLink
      to={route.path}
      className={navItemClass(active)}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
    >
      {Icon ? (
        <Icon className="h-4 w-4 shrink-0" />
      ) : (
        <span className="h-4 w-4 shrink-0" aria-hidden="true" />
      )}
      <span className="truncate">{route.nav.label}</span>
    </NavLink>
  );
}

interface NavListProps {
  /** Invoked after a nav link is clicked (used to close the mobile drawer). */
  onNavigate?: () => void;
  /**
   * Rendered inside the mobile drawer. Adds an in-drawer search entry and
   * auto-expands the group containing the active route on open.
   */
  mobile?: boolean;
}

/** The shared nav content rendered in both the desktop rail and the mobile drawer. */
function NavList({ onNavigate, mobile = false }: NavListProps): React.ReactElement {
  const { isLowPower } = usePerformance();
  const groups = useNavGroups();
  const location = useLocation();

  // Exactly one entry is highlighted, chosen by IA: the URL's route, then its
  // nearest listed ancestor, so a section entry stays active on its child
  // pages even when their URLs live elsewhere (e.g. a system's health check).
  const allRoutes = pluginRegistry.getAllRoutes();
  const iaTree = pluginRegistry.getIaTree();
  const activeId = useMemo(
    () =>
      selectActiveNavRouteId({
        pathname: location.pathname,
        routes: allRoutes,
        tree: iaTree,
        visibleNavIds: new Set(
          groups.flatMap((g) => g.items.map((route) => route.id)),
        ),
      }),
    [groups, allRoutes, iaTree, location.pathname],
  );

  const activeGroup = useMemo(
    () =>
      groups.find((g) => g.items.some((route) => route.id === activeId))
        ?.group,
    [groups, activeId],
  );

  // The mobile drawer remounts on each open; seeding its state without an
  // explicit "collapsed" choice for the active group reveals the current page
  // on open (#01-11) without persisting that change for desktop.
  const [overrides, setOverrides] = useState<GroupCollapseOverrides>(() => {
    const persisted = loadGroupOverrides();
    if (mobile && activeGroup && persisted[activeGroup] === true) {
      const rest = { ...persisted };
      delete rest[activeGroup];
      return rest;
    }
    return persisted;
  });

  const collapsedFor = (group: string): boolean =>
    isGroupCollapsed({
      group,
      overrides,
      collapsedByDefault: COLLAPSED_BY_DEFAULT,
      activeGroup,
    });

  const toggleGroup = (group: string): void => {
    const next = { ...overrides, [group]: !collapsedFor(group) };
    persistGroupOverrides(next);
    setOverrides(next);
  };

  // Recovery affordance (#01-9): expand every headed group at once.
  const expandAll = (): void => {
    const next: GroupCollapseOverrides = { ...overrides };
    for (const { group, flat } of groups) {
      if (!flat) next[group] = false;
    }
    persistGroupOverrides(next);
    setOverrides(next);
  };

  // Offer "expand all" only when the user has EXPLICITLY collapsed a headed
  // group. Groups collapsed by default (Settings: Platform) are the intended
  // resting state, not something to recover from, so they don't trigger it -
  // otherwise the button would be permanent chrome.
  const hasCollapsedGroup = groups.some(
    (g) => !g.flat && overrides[g.group] === true,
  );

  return (
    <nav className="flex flex-col gap-1 p-3" aria-label="Primary">
      {/* In-drawer search shortcut (#01-11): opens the same ⌘K palette. */}
      {mobile && (
        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            openSearchPalette();
          }}
          className={cn(navItemClass(false), "mb-1")}
        >
          <Search className="h-4 w-4 shrink-0" />
          <span className="truncate">Search...</span>
        </button>
      )}

      {/* Home is the one entry the shell owns (route "/"). */}
      <NavLink to="/" end className={({ isActive }) => navItemClass(isActive)} onClick={onNavigate}>
        <LayoutDashboard className="h-4 w-4 shrink-0" />
        <span className="truncate">{HOME_LABEL}</span>
      </NavLink>

      {hasCollapsedGroup && (
        <button
          type="button"
          onClick={expandAll}
          className="mt-1 flex items-center gap-2 self-start px-3 py-1 text-xs font-medium text-muted-foreground/70 hover:text-muted-foreground"
        >
          <ChevronsDownUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Expand all</span>
        </button>
      )}

      {groups.map(({ group, items, flat }) => {
        // Single-entry groups render flat (no header) to cut chrome (#01-12).
        if (flat) {
          return (
            <div key={group} className="mt-1 flex flex-col gap-0.5">
              {items.map((route) => (
                <NavLeaf
                  key={route.id}
                  route={route}
                  activeId={activeId}
                  onNavigate={onNavigate}
                />
              ))}
            </div>
          );
        }

        const isCollapsed = collapsedFor(group);
        return (
          <div key={group} className="mt-2">
            <button
              type="button"
              onClick={() => toggleGroup(group)}
              aria-expanded={!isCollapsed}
              className="flex w-full items-center justify-between px-3 py-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground/70 hover:text-muted-foreground"
            >
              <span className="truncate">{groupLabel(group)}</span>
              <ChevronDown
                className={cn(
                  "h-3.5 w-3.5 shrink-0",
                  !isLowPower && "transition-transform",
                  isCollapsed && "-rotate-90",
                )}
                aria-hidden="true"
              />
            </button>
            {!isCollapsed && (
              <div className="mt-1 flex flex-col gap-0.5">
                {items.map((route) => (
                  <NavLeaf
                    key={route.id}
                    route={route}
                    activeId={activeId}
                    onNavigate={onNavigate}
                  />
                ))}
              </div>
            )}
          </div>
        );
      })}

      {/* The in-app user guide is a shell-owned external entry (the backend
          serves the static Astro docs at /checkstack/* same-origin). It sits
          below every section so it is always one click away. */}
      <a
        href={docsPath(APP_DOC_SLUGS.userGuideHome)}
        target="_blank"
        rel="noreferrer"
        title="Open the user guide (opens in a new tab)"
        className={cn(navItemClass(false), "mt-3")}
        onClick={onNavigate}
      >
        <BookOpen className="h-4 w-4 shrink-0" />
        <span className="truncate">Docs</span>
        {/* External-link marker (#01-8): signals this entry leaves the app. */}
        <ExternalLink
          className="ml-auto h-3.5 w-3.5 shrink-0 text-muted-foreground/60"
          aria-hidden="true"
        />
      </a>
    </nav>
  );
}

export interface SidebarProps {
  /** Whether the mobile drawer is open. */
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
}

/**
 * Primary app navigation. A persistent rail on >= md screens; a slide-over
 * drawer (reusing the UI `Sheet`) on small screens, controlled by the navbar
 * hamburger. Nav entries come from routes that declare `nav` metadata and are
 * filtered by the user's access rules.
 */
export function Sidebar({
  mobileOpen,
  onMobileOpenChange,
}: SidebarProps): React.ReactElement {
  return (
    <>
      {/* Fills the shell row (height comes from the flex parent); scrolls
          independently of the main content. */}
      <aside className="hidden md:flex flex-col w-60 shrink-0 border-r border-border bg-surface overflow-y-auto">
        <NavList />
      </aside>

      <Sheet open={mobileOpen} onOpenChange={onMobileOpenChange}>
        <SheetContent className="p-0 overflow-y-auto">
          <SheetHeader className="px-4 py-3 border-b border-border">
            <SheetTitle className="text-base">Navigation</SheetTitle>
          </SheetHeader>
          <NavList mobile onNavigate={() => onMobileOpenChange(false)} />
        </SheetContent>
      </Sheet>
    </>
  );
}
