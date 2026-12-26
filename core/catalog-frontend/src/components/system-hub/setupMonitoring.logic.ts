import type { StatusKind } from "@checkstack/common";
import { SystemTabIds } from "@checkstack/catalog-common";

export interface SetupShortcut {
  id: string;
  label: string;
  tabId: string;
  /** Query string that opens the tab's add form, when it has one. */
  search?: string;
}

const SHORTCUTS: readonly SetupShortcut[] = [
  { id: "check", label: "New health check", tabId: SystemTabIds.checks },
  { id: "slo", label: "New SLO", tabId: SystemTabIds.slos },
  {
    id: "dependency",
    label: "New dependency",
    tabId: SystemTabIds.dependencies,
    search: "?action=add",
  },
];

/**
 * The first steps offered on an Overview that has nothing to show: only the
 * ones whose tab exists for this caller (a viewer, or a plugin that is not
 * installed, never gets a dead link). Empty for a caller who cannot manage
 * the system.
 */
export function setupShortcuts({
  availableTabs,
  canManageSystem,
}: {
  availableTabs: ReadonlySet<string>;
  canManageSystem: boolean;
}): SetupShortcut[] {
  if (!canManageSystem) return [];
  return SHORTCUTS.filter((shortcut) => availableTabs.has(shortcut.tabId));
}

/**
 * The text of an Overview with no cards. A system without a check can still
 * have a status (a dependency is down, an incident is open), so it says "no
 * status" only when the page header shows none.
 */
export function setupText({
  status,
  canManageSystem,
}: {
  status: StatusKind | undefined;
  canManageSystem: boolean;
}): string {
  const text =
    status === undefined || status === "nodata"
      ? "Nothing is monitored on this system yet, so there is no status to show."
      : "This system has no health checks of its own yet.";
  return canManageSystem ? `${text} Start with one of these.` : text;
}
