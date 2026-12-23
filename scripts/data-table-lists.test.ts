/**
 * Guards for lists built on `DataTable`.
 *
 * 1. A list whose filters match nothing says so through `NoResultsState`
 *    ("No systems match" and "Clear filters"). `ListEmptyState` would say
 *    "No systems yet" over a list that has some.
 * 2. The view switch of a list is the `view` prop of its table, which puts it
 *    first in the filter row and keeps it on an empty list. In the page header
 *    it is far from the rows it changes.
 * 3. The files still on the column ARRAY, whose cards are written by hand. The
 *    list only shrinks: a new list describes its columns as slots
 *    (`ListColumns`), and a migrated file leaves the list.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.resolve(import.meta.dir, "..");

/** Every JSX element `<name ...>` up to where its attributes end. */
function openingTags({ source, name }: { source: string; name: string }): string[] {
  const tags: string[] = [];
  for (const match of source.matchAll(new RegExp(String.raw`<${name}(?=[\s/>])`, "g"))) {
    let depth = 0;
    let end = match.index;
    for (; end < source.length; end += 1) {
      const char = source[end];
      if (char === "{") depth += 1;
      else if (char === "}") depth -= 1;
      else if (char === ">" && depth === 0) break;
    }
    tags.push(source.slice(match.index, end));
  }
  return tags;
}

const NO_MATCH = /\bNo [\w\s-]*\bmatch(?:es)?\b|\bmatch(?:es)? (?:your|the current|this|these|the)\b[\w\s]*(?:search|filters?|selection)/;

const saysNoMatch = (source: string) =>
  openingTags({ source, name: "ListEmptyState" }).some((tag) => NO_MATCH.test(tag));

const headerHoldsView = (source: string) =>
  source.includes("<DataTable") &&
  openingTags({ source, name: "PageLayout" }).some((tag) => tag.includes("<SegmentedControl"));

/** `renderMobileCard` or a typed column array: the form without slots. */
const usesColumnArray = (source: string) =>
  source.includes("<DataTable") &&
  (/\bDataTableColumn</.test(source) || /\brenderMobileCard=/.test(source));

const files = [...new Glob("{core,plugins}/*/src/**/*.tsx").scanSync({ cwd: ROOT })]
  .filter((file) => !file.startsWith("core/ui/") && !file.includes(".test."))
  .map((file) => ({ file, source: readFileSync(path.join(ROOT, file), "utf8") }));
const matching = (test: (source: string) => boolean) =>
  files.filter(({ source }) => test(source)).map(({ file }) => file).sort();

const COLUMN_ARRAYS: string[] = [
  "core/about-frontend/src/AboutPage.tsx",
  "core/announcement-frontend/src/pages/AnnouncementManagePage.tsx",
  "core/anomaly-frontend/src/pages/AnomalyRulesTable.tsx",
  "core/anomaly-frontend/src/pages/DetectedAnomalies.tsx",
  "core/auth-frontend/src/components/ApplicationsTab.tsx",
  "core/auth-frontend/src/components/LinkRequestsTab.tsx",
  "core/auth-frontend/src/components/RolesTab.tsx",
  "core/auth-frontend/src/components/TeamsTab.tsx",
  "core/auth-frontend/src/components/UsersTab.tsx",
  "core/auth-frontend/src/components/sessions/OAuthClientsCard.tsx",
  "core/automation-frontend/src/pages/AllRunsPanel.tsx",
  "core/automation-frontend/src/pages/AutomationsListPanel.tsx",
  "core/automation-frontend/src/pages/RunsPage.tsx",
  "core/cache-frontend/src/components/CacheEntriesTable.tsx",
  "core/catalog-frontend/src/components/manage/EnvironmentsTab.tsx",
  "core/catalog-frontend/src/components/manage/GroupsTab.tsx",
  "core/catalog-frontend/src/components/manage/SystemsTab.tsx",
  "core/gitops-frontend/src/components/ProviderList.tsx",
  "core/healthcheck-frontend/src/components/HealthCheckList.tsx",
  "core/healthcheck-frontend/src/components/HealthCheckRunsTable.tsx",
  "core/incident-frontend/src/components/SystemIncidentsTab.tsx",
  "core/incident-frontend/src/pages/IncidentsPage.tsx",
  "core/integration-frontend/src/pages/ProviderConnectionsPage.tsx",
  "core/logstream-frontend/src/components/signals/LogsSignalsTab.tsx",
  "core/logstream-frontend/src/components/tabs/PatternsTab.tsx",
  "core/logstream-frontend/src/pages/LogStreamListPage.tsx",
  "core/maintenance-frontend/src/components/SystemMaintenanceSection.tsx",
  "core/maintenance-frontend/src/pages/MaintenancesPage.tsx",
  "core/metricstream-frontend/src/pages/MetricStreamListPage.tsx",
  "core/notification-frontend/src/pages/DeliveryAttemptsPage.tsx",
  "core/oncall-frontend/src/pages/PagesPage.tsx",
  "core/oncall-frontend/src/pages/PagingSyncPage.tsx",
  "core/oncall-frontend/src/pages/PoliciesPage.tsx",
  "core/oncall-frontend/src/pages/SchedulesPage.tsx",
  "core/pluginmanager-frontend/src/pages/InstalledPluginsPage.tsx",
  "core/pluginmanager-frontend/src/pages/PluginEventsPage.tsx",
  "core/queue-frontend/src/components/QueueRuntimePanel.tsx",
  "core/satellite-frontend/src/pages/SatelliteListPage.tsx",
  "core/slo-frontend/src/pages/SlosPage.tsx",
  "core/status-page-frontend/src/pages/StatusPagesListPage.tsx",
  "core/telemetry-frontend/src/pages/SourcesPage.tsx",
  "core/tracestream-frontend/src/components/signals/TracesSignalsTab.tsx",
  "core/tracestream-frontend/src/pages/TraceStreamListPage.tsx",
];

describe("lists", () => {
  it("no ListEmptyState stands in for a filter without a match", () => {
    expect(matching(saysNoMatch)).toEqual([]);
  });

  it("no page header holds the view switch of a table", () => {
    expect(matching(headerHoldsView)).toEqual([]);
  });

  it("only the listed files still describe columns as an array", () => {
    expect(matching(usesColumnArray)).toEqual(COLUMN_ARRAYS);
  });

  it("recognises the patterns", () => {
    expect(saysNoMatch('<ListEmptyState resource="pages" description="No pages match your search." />')).toBe(true);
    expect(saysNoMatch('<ListEmptyState resource="pages" actions={a > b ? <X /> : null} description="Nothing matches the current filters." />')).toBe(true);
    expect(saysNoMatch('<ListEmptyState resource="pages" description="Add one." />')).toBe(false);
    expect(headerHoldsView("<PageLayout actions={<SegmentedControl />}><DataTable /></PageLayout>")).toBe(true);
    expect(headerHoldsView("<PageLayout title='x'><SegmentedControl /><DataTable /></PageLayout>")).toBe(false);
    expect(usesColumnArray("const c: DataTableColumn<Row>[] = []; <DataTable />")).toBe(true);
    expect(usesColumnArray("const c: ListColumns<Row> = {}; <DataTable />")).toBe(false);
  });
});
