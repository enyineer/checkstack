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
 * - Runs only with the GLOBAL read rule: `listRuns` without an automation id
 *   is parent-scoped and fails closed for team-scoped callers, who read runs
 *   per automation instead.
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

/**
 * The system an Automations link narrows the list to. `?system=` is the
 * canonical param (same as the incident, maintenance and SLO indexes);
 * `?systemId=` is accepted as an alias.
 */
export function systemFilterFromSearch({
  searchParams,
}: {
  searchParams: URLSearchParams;
}): string | undefined {
  const value = searchParams.get("system") ?? searchParams.get("systemId");
  return value && value.length > 0 ? value : undefined;
}

/** The query string without the system filter (both spellings). */
export function withoutSystemFilter({
  searchParams,
}: {
  searchParams: URLSearchParams;
}): URLSearchParams {
  const next = new URLSearchParams(searchParams);
  next.delete("system");
  next.delete("systemId");
  next.delete("systemName");
  return next;
}

/**
 * The display name the linking page passed along with the system filter
 * (`?systemName=`), so the chip can name the system without this platform
 * plugin reading the catalog. Falls back to the id.
 */
export function systemFilterLabelFromSearch({
  searchParams,
  systemId,
}: {
  searchParams: URLSearchParams;
  systemId: string;
}): string {
  const name = searchParams.get("systemName");
  return name && name.length > 0 ? name : systemId;
}

/** The Automations list narrowed to the automations that ran for one system. */
export function automationsForSystemHref({
  listPath,
  systemId,
  systemName,
}: {
  listPath: string;
  systemId: string;
  systemName?: string;
}): string {
  const params = new URLSearchParams({ system: systemId });
  if (systemName) params.set("systemName", systemName);
  return `${listPath}?${params.toString()}`;
}
