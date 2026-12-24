import {
  isSystemTabVisible,
  isValidSystemTabId,
  orderSystemTabs,
  SystemTabIds,
  type SystemTabState,
} from "@checkstack/catalog-common";

/** What the page knows about one contributed tab (from the slot metadata). */
export interface HubTabDescriptor {
  id: string;
  label: string;
  order: number;
  pinned?: "end";
  configurable?: boolean;
  /** `container` tabs have no data of their own: their sections decide. */
  kind: "owned" | "container";
}

/** A section probe's report, tagged with the tab it renders in. */
export interface HubSectionReport {
  tabId: string;
  state: SystemTabState | undefined;
}

/** One entry of the rendered tab bar. */
export interface HubTabBarItem {
  id: string;
  label: string;
  /** Gray total and red numerator; omitted when the tab reports no count. */
  count?: { problems?: number; total?: number };
  align?: "end";
}

/** The built-in tabs every system has (catalog renders them itself). */
export const BUILT_IN_TABS: readonly HubTabDescriptor[] = [
  { id: SystemTabIds.overview, label: "Overview", order: 0, kind: "owned" },
  {
    id: SystemTabIds.settings,
    label: "Settings",
    order: 1000,
    pinned: "end",
    kind: "owned",
  },
];

const isBuiltIn = (id: string) =>
  id === SystemTabIds.overview || id === SystemTabIds.settings;

/**
 * Keep the contributed tabs the page can render: valid URL ids, no clash with
 * the built-in Overview / Settings, first registration wins on a duplicate id.
 */
export function sanitizeHubTabs(
  tabs: readonly HubTabDescriptor[],
): HubTabDescriptor[] {
  const seen = new Set<string>();
  const kept: HubTabDescriptor[] = [];
  for (const tab of tabs) {
    if (!isValidSystemTabId(tab.id) || isBuiltIn(tab.id) || seen.has(tab.id)) {
      continue;
    }
    seen.add(tab.id);
    kept.push(tab);
  }
  return kept;
}

function sumCounts(states: readonly SystemTabState[]): {
  total?: number;
  problems?: number;
} {
  let total: number | undefined;
  let problems: number | undefined;
  for (const state of states) {
    if (state.count !== undefined) total = (total ?? 0) + state.count;
    if (state.problemCount !== undefined) {
      problems = (problems ?? 0) + state.problemCount;
    }
  }
  return { total, problems };
}

/** The reports a tab's state is made of (a container has only its sections'). */
function reportsOf({
  tab,
  ownState,
  sections,
}: {
  tab: HubTabDescriptor;
  ownState: SystemTabState | undefined;
  sections: readonly HubSectionReport[];
}) {
  const sectionStates = sections
    .filter((section) => section.tabId === tab.id)
    .map((section) => section.state);
  const reports =
    tab.kind === "container" ? sectionStates : [ownState, ...sectionStates];
  const known = reports.filter(
    (state): state is SystemTabState => state !== undefined,
  );
  return { reports, known };
}

/** The merged state of one tab: its own report plus its sections'. */
export interface MergedTabState {
  visible: boolean;
  /** At least one report (own or section) is still missing or loading. */
  pending: boolean;
  /** The caller may read none of its reports (or nothing reports into it). */
  denied: boolean;
  count?: { problems?: number; total?: number };
}

/**
 * Merge a tab's own state with the states of the sections other plugins add
 * to it. Counts are summed; a tab is visible when it or any section has
 * content, or when the caller manages the system and the tab is configurable.
 * A tab the caller may not read is never visible: it would say "nothing here".
 */
export function mergeTabState({
  tab,
  ownState,
  sections,
  canManageSystem,
}: {
  tab: HubTabDescriptor;
  ownState: SystemTabState | undefined;
  sections: readonly HubSectionReport[];
  canManageSystem: boolean;
}): MergedTabState {
  const { reports, known } = reportsOf({ tab, ownState, sections });
  const denied =
    known.length === reports.length &&
    known.every((state) => state.denied === true);
  const pending =
    reports.length > known.length || known.some((state) => state.loading);
  const hasContent = known.some((state) => state.visible);
  const visible =
    !denied &&
    isSystemTabVisible({
      id: tab.id,
      hasContent,
      configurable: tab.configurable ?? false,
      canManageSystem,
    });
  const { total, problems } = sumCounts(known.filter((state) => state.visible));
  const count =
    total === undefined && problems === undefined
      ? undefined
      : { total, problems: problems && problems > 0 ? problems : undefined };
  return { visible, pending, denied, count };
}

/** What an open tab without content says: nothing there, or nothing you can see. */
export type TabEmptiness = "empty" | "nothing-visible";

/**
 * Whether an open tab shows its shared empty state instead of its (blank)
 * body: every report (own and sections) has settled and none has content.
 * `undefined` = show the body: it has content, it still loads, or the caller
 * may not read it. A failed read counts as content, so the body says so.
 */
export function tabEmptiness({
  tab,
  ownState,
  sections,
}: {
  tab: HubTabDescriptor;
  ownState: SystemTabState | undefined;
  sections: readonly HubSectionReport[];
}): TabEmptiness | undefined {
  const { reports, known } = reportsOf({ tab, ownState, sections });
  if (known.length < reports.length) return undefined;
  if (known.some((state) => state.loading || state.visible)) return undefined;
  if (known.length > 0 && known.every((state) => state.denied)) return undefined;
  return known.some((state) => state.denied || state.partial)
    ? "nothing-visible"
    : "empty";
}

/**
 * The intent a tab deep link carries (`?action=add`), or `undefined`. A tab
 * opened with an intent shows its body (which acts on it) even while it has no
 * content, so an empty-state call to action can land on the form it opens.
 */
export function tabIntentFromSearch({
  searchParams,
}: {
  searchParams: URLSearchParams;
}): string | undefined {
  const value = searchParams.get("action");
  return value && value.length > 0 ? value : undefined;
}

/**
 * The tab bar: Overview first, contributed tabs in `order`, Settings pinned
 * to the right. Hidden tabs are dropped, except the one the URL asks for
 * (it opens with its empty state); a pending tab stays out until it
 * reports (the page shows skeleton chips until every tab has settled).
 */
export function buildHubTabBar({
  tabs,
  ownStates,
  sections,
  canManageSystem,
  requested,
}: {
  tabs: readonly HubTabDescriptor[];
  ownStates: Readonly<Record<string, SystemTabState | undefined>>;
  sections: readonly HubSectionReport[];
  canManageSystem: boolean;
  /** The tab the URL asks for: in the bar even when it is empty. */
  requested?: string;
}): { items: HubTabBarItem[]; settled: boolean } {
  let settled = true;
  const visible: (HubTabDescriptor & { count?: HubTabBarItem["count"] })[] = [
    ...BUILT_IN_TABS,
  ];
  for (const tab of sanitizeHubTabs(tabs)) {
    const merged = mergeTabState({
      tab,
      ownState: ownStates[tab.id],
      sections,
      canManageSystem,
    });
    if (merged.pending) settled = false;
    const opened = tab.id === requested && !merged.denied;
    if ((merged.visible || opened) && !merged.pending) {
      visible.push({ ...tab, count: merged.count });
    }
  }
  const items = orderSystemTabs(visible).map(
    (tab): HubTabBarItem => ({
      id: tab.id,
      label: tab.label,
      ...(tab.count ? { count: tab.count } : {}),
      ...(tab.pinned === "end" ? { align: "end" as const } : {}),
    }),
  );
  return { items, settled };
}

/**
 * Which tab to show for the URL's `tab` segment:
 * - none -> Overview;
 * - a visible tab -> that tab;
 * - unknown or not readable -> keep waiting while tabs still settle (`pending`),
 *   then `redirect` to Overview (replace, so Back skips the dead URL).
 */
export function resolveActiveTab({
  requested,
  visibleIds,
  settled,
}: {
  requested: string | undefined;
  visibleIds: readonly string[];
  settled: boolean;
}):
  | { kind: "show"; tabId: string }
  | { kind: "pending" }
  | { kind: "redirect"; tabId: string } {
  if (requested === undefined || requested === SystemTabIds.overview) {
    return { kind: "show", tabId: SystemTabIds.overview };
  }
  if (visibleIds.includes(requested)) return { kind: "show", tabId: requested };
  if (!settled) return { kind: "pending" };
  return { kind: "redirect", tabId: SystemTabIds.overview };
}
