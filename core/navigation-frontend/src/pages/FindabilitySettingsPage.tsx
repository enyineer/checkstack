import React, { useState } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { APP_DOC_SLUGS, docsPath, CHANGES_SAVED, doneText } from "@checkstack/common";
import {
  NavigationApi,
  findabilitySettings,
  type FindabilityReport,
} from "@checkstack/navigation-common";
import {
  Button,
  useConfirm,
  EmptyState,
  QueryBoundary,
  SegmentedControl,
  SettingsForm,
  SettingsPageLayout,
  SettingsSection,
  linkClass,
  formatNumber,
  StatTile,
  Subheading,
  DataTable,
  NoValue,
  type ListColumns,
  type ListFactColumn,
} from "@checkstack/ui";
import { useRoutes } from "../hooks";
import {
  REPORT_WINDOWS,
  formatReachTime,
  routeLabel,
  type ReportWindow,
} from "../findability-report.logic";

/**
 * Settings > Platform > Search statistics: the opt-in (default
 * off) and what was counted.
 */
export function FindabilitySettingsPage(): React.ReactElement {
  return (
    <SettingsPageLayout width="table" title="Search statistics">
      <div className="space-y-6">
        <CollectionSection />
        <ReportSection />
      </div>
    </SettingsPageLayout>
  );
}

function CollectionSection(): React.ReactElement {
  const client = usePluginClient(NavigationApi);
  // `gcTime: 0`: the form seeds from this query once, so a reopened page
  // never starts from a pre-save cache entry.
  const settings = client.getFindabilitySettings.useGatedQuery({}, { gcTime: 0, keepOnError: true });
  const update = client.setFindabilitySettings.useMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the settings" },
  });
  const clear = client.clearFindabilityData.useMutation({
    toast: { ok: doneText({ thing: "Statistics", done: "deleted" }), fail: "Could not delete the statistics" },
  });
  const confirm = useConfirm();
  const requestClear = async () => {
    const confirmed = await confirm.confirmDelete({
      type: "statistics",
      name: "all statistics",
      loses: "Every count starts again at zero. The settings stay as they are.",
    });
    if (confirmed) clear.mutate({});
  };

  return (
    <SettingsSection
      id="collection"
      title="What is counted"
      description={
        <>
          Only counts are stored: not who searched, and no full addresses.
          Nothing leaves this server.{" "}
          <a
            className={linkClass}
            href={docsPath({ slug: APP_DOC_SLUGS.findabilityTelemetry })}
          >
            What exactly is counted
          </a>
        </>
      }
      actions={
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void requestClear()}
          disabled={clear.isPending}
        >
          Delete statistics
        </Button>
      }
    >
      <QueryBoundary
        query={settings}
        resource="the settings"
        kind="form"
      >
        {(current) => (
          <SettingsForm
            id="field-findability-collection"
            settings={findabilitySettings}
            value={current}
            onSave={(value) => update.mutateAsync(value)}
            pending={update.isPending}
          />
        )}
      </QueryBoundary>
    </SettingsSection>
  );
}

const WINDOW_OPTIONS = REPORT_WINDOWS.map((value) => ({
  value,
  label: `${value} days`,
}));

function ReportSection(): React.ReactElement {
  const client = usePluginClient(NavigationApi);
  const [reportWindow, setReportWindow] = useState<ReportWindow>("30");
  const report = client.getFindabilityReport.useGatedQuery({ days: Number(reportWindow) });

  return (
    <SettingsSection
      id="report"
      title="Report"
      description="What people looked for and where they got stuck."
      actions={
        <SegmentedControl
          options={WINDOW_OPTIONS}
          value={reportWindow}
          onValueChange={setReportWindow}
          ariaLabel="Time range"
          size="sm"
        />
      }
    >
      <QueryBoundary query={report} resource="the report" kind="table">
        {(data) => <ReportBody report={data} />}
      </QueryBoundary>
    </SettingsSection>
  );
}

function ReportBody({
  report,
}: {
  report: FindabilityReport;
}): React.ReactElement {
  const routes = useRoutes();
  const label = (routeId: string) => routeLabel({ routeId, routes });
  const { totals } = report;
  const isEmpty =
    totals.pageViews === 0 &&
    totals.searchNavigations === 0 &&
    totals.searchesAbandoned === 0 &&
    totals.searchesWithoutResults === 0 &&
    totals.deadEnds === 0;

  if (isEmpty) {
    return (
      <EmptyState
        title="No data yet"
        description={
          report.enabled
            ? "The first counts show up a few minutes after people use Checkstack."
            : "Counting is off. Turn it on above to start."
        }
      />
    );
  }

  return (
    <div className="space-y-6 text-sm">
      <div className="grid grid-cols-2 gap-3">
        <Total label="Page views" value={totals.pageViews} />
        <Total label="Pages left at once" value={totals.deadEnds} />
      </div>

      <div className="space-y-2">
        <Subheading>Searches</Subheading>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Total label="Led to a page" value={totals.searchNavigations} />
          <Total label="Given up" value={totals.searchesAbandoned} />
          <Total label="Found nothing" value={totals.searchesWithoutResults} />
        </div>
      </div>

      <ReportTable
        title="Pages people leave at once"
        rows={report.deadEnds}
        columns={{
          name: {
            nameOf: "Page",
            text: (row) =>
              row.pathPattern === "" ? label(row.routeId) : `${row.pathPattern} (not found)`,
            description: (row) =>
              `${formatNumber(row.pageViews)} ${row.pageViews === 1 ? "view" : "views"}`,
          },
          facts: [
            countColumn<FindabilityReport["deadEnds"][number]>({ id: "notFound", header: "Not found", value: (row) => row.notFound }),
            countColumn<FindabilityReport["deadEnds"][number]>({ id: "bounces", header: "Went back", value: (row) => row.bounces }),
            countColumn<FindabilityReport["deadEnds"][number]>({ id: "empty", header: "Nothing on it", value: (row) => row.emptyStateExits }),
          ],
        }}
      />
      <ReportTable
        title="Pages that take long to reach"
        rows={report.slowestToReach}
        columns={{
          name: { nameOf: "Page", text: (row) => label(row.routeId) },
          facts: [
            reachColumn<FindabilityReport["slowestToReach"][number]>({
              id: "fromHome",
              header: "From Home",
              time: (row) => row.avgMsFromHome,
              samples: (row) => row.samplesFromHome,
            }),
            reachColumn<FindabilityReport["slowestToReach"][number]>({
              id: "fromStart",
              header: "From opening Checkstack",
              time: (row) => row.avgMsFromStart,
              samples: (row) => row.samplesFromStart,
            }),
          ],
        }}
      />
      <ReportTable
        title="Pages people search for"
        rows={report.searchDestinations}
        columns={{
          name: { nameOf: "Page", text: (row) => label(row.routeId) },
          facts: [countColumn<FindabilityReport["searchDestinations"][number]>({ id: "searches", header: "Searches", value: (row) => row.count })],
        }}
      />
      <ReportTable
        title="Searches that lead nowhere"
        rows={report.searchesLedNowhere}
        columns={{
          name: {
            nameOf: "Search words",
            text: (row) => (row.term === "" ? "Not kept" : row.term),
          },
          facts: [
            countColumn<FindabilityReport["searchesLedNowhere"][number]>({ id: "withoutResults", header: "Found nothing", value: (row) => row.withoutResults }),
            countColumn<FindabilityReport["searchesLedNowhere"][number]>({ id: "abandoned", header: "Given up", value: (row) => row.abandoned }),
          ],
        }}
      />
    </div>
  );
}

/** A number of one report row. */
function countColumn<TRow>({
  id,
  header,
  value,
}: {
  id: string;
  header: string;
  value: (row: TRow) => number;
}): ListFactColumn<TRow> {
  return {
    id,
    header,
    priority: "high",
    card: true,
    width: "7rem",
    numeric: true,
    sortValue: value,
    cell: (row) => formatNumber(value(row)),
  };
}

/** How long a page took to reach, and from how many visits that average is. */
function reachColumn<TRow>({
  id,
  header,
  time,
  samples,
}: {
  id: string;
  header: string;
  time: (row: TRow) => number | null;
  samples: (row: TRow) => number;
}): ListFactColumn<TRow> {
  return {
    id,
    header,
    priority: "high",
    card: true,
    width: "11rem",
    numeric: true,
    sortValue: (row) => time(row) ?? undefined,
    cell: (row) =>
      samples(row) === 0 ? (
        <NoValue word="Never" />
      ) : (
        `${formatReachTime(time(row))} (${formatNumber(samples(row))} ${samples(row) === 1 ? "time" : "times"})`
      ),
  };
}

function Total({
  label,
  value,
}: {
  label: string;
  value: number;
}): React.ReactElement {
  return <StatTile label={label} value={formatNumber(value)} />;
}

function ReportTable<TRow>({
  title,
  columns,
  rows,
}: {
  title: string;
  columns: ListColumns<TRow>;
  rows: readonly TRow[];
}): React.ReactElement {
  const ids = new Map(rows.map((row, index) => [row, String(index)]));
  return (
    <div className="space-y-2">
      <Subheading>{title}</Subheading>
      {rows.length === 0 ? (
        <p className="text-muted-foreground">Nothing counted yet.</p>
      ) : (
        <DataTable
          data={[...rows]}
          columns={columns}
          noun={{ singular: "row", plural: title.toLowerCase() }}
          getRowId={(row) => ids.get(row) ?? ""}
          searchable={false}
        />
      )}
    </div>
  );
}
