import { SystemTabIds } from "@checkstack/catalog-common";

export interface SetupShortcut {
  id: string;
  label: string;
  tabId: string;
  /** Query string that opens the tab's add form, when it has one. */
  search?: string;
}

const SHORTCUTS: readonly SetupShortcut[] = [
  { id: "check", label: "Add a health check", tabId: SystemTabIds.checks },
  { id: "slo", label: "Add an SLO", tabId: SystemTabIds.slos },
  {
    id: "dependency",
    label: "Add a dependency",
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
