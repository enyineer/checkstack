/**
 * Pure helpers for the Automations page tabs. Each tab has its own route, so
 * the active tab comes from the route the page was mounted for, and switching
 * tabs navigates to that tab's route.
 */

export const AUTOMATION_TABS = [
  "automations",
  "runs",
  "templates",
  "playground",
] as const;
export type AutomationTab = (typeof AUTOMATION_TABS)[number];

/** Labels of the tabs, in display order. */
export const AUTOMATION_TAB_LABELS: Record<AutomationTab, string> = {
  automations: "Automations",
  runs: "Runs",
  templates: "Templates",
  playground: "Playground",
};

/**
 * Which tabs the caller may see:
 * - Automations and Playground for anyone who reaches the page (team grants
 *   included; the list post-filters, rendering is a type-scoped utility).
 * - Runs for anyone who may call `listRuns` (team grants included; it returns
 *   the runs of the automations they may read), the same gate as its route.
 * - Templates only for callers who may create an automation.
 */
export function visibleAutomationTabs({
  canReadAllRuns,
  canCreate,
}: {
  canReadAllRuns: boolean;
  canCreate: boolean;
}): AutomationTab[] {
  return AUTOMATION_TABS.filter((tab) => {
    if (tab === "runs") return canReadAllRuns;
    if (tab === "templates") return canCreate;
    return true;
  });
}

/** The tab to show: the route's tab when visible, else Automations. */
export function resolveAutomationTab({
  routeTab,
  visible,
}: {
  routeTab: AutomationTab;
  visible: readonly AutomationTab[];
}): AutomationTab {
  return visible.includes(routeTab) ? routeTab : "automations";
}

/** Narrow a tab id from the Tabs control. */
export function isAutomationTab(value: string): value is AutomationTab {
  return (AUTOMATION_TABS as readonly string[]).includes(value);
}

