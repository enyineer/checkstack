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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@checkstack/ui";
import { useRoutes } from "../hooks";
import {
  REPORT_WINDOWS,
  formatReachTime,
  routeLabel,
  type ReportWindow,
} from "../findability-report.logic";

/**
 * Settings > Platform > Search and navigation statistics: the opt-in (default
 * off) and what was counted.
 */
export function FindabilitySettingsPage(): React.ReactElement {
  return (
    <SettingsPageLayout width="table" title="Search and navigation statistics">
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
  const settings = client.getFindabilitySettings.useGatedQuery({}, { gcTime: 0 });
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
        headers={["Page", "Not found", "Went back", "Nothing on it", "Views"]}
        rows={report.deadEnds.map((row) => [
          row.pathPattern === "" ? label(row.routeId) : `${row.pathPattern} (not found)`,
          row.notFound,
          row.bounces,
          row.emptyStateExits,
          row.pageViews,
        ])}
      />
      <ReportTable
        title="Pages that take long to reach"
        headers={["Page", "From Home", "Times", "From opening Checkstack", "Times"]}
        rows={report.slowestToReach.map((row) => [
          label(row.routeId),
          formatReachTime(row.avgMsFromHome),
          row.samplesFromHome,
          formatReachTime(row.avgMsFromStart),
          row.samplesFromStart,
        ])}
      />
      <ReportTable
        title="Pages people search for"
        headers={["Page", "Searches"]}
        rows={report.searchDestinations.map((row) => [label(row.routeId), row.count])}
      />
      <ReportTable
        title="Searches that lead nowhere"
        headers={["Search words", "Found nothing", "Given up"]}
        rows={report.searchesLedNowhere.map((row) => [
          row.term === "" ? "Not kept" : row.term,
          row.withoutResults,
          row.abandoned,
        ])}
      />
    </div>
  );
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

function ReportTable({
  title,
  headers,
  rows,
}: {
  title: string;
  headers: readonly string[];
  rows: readonly (readonly (string | number)[])[];
}): React.ReactElement {
  return (
    <div className="space-y-2">
      <Subheading>{title}</Subheading>
      {rows.length === 0 ? (
        <p className="text-muted-foreground">Nothing counted yet.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              {headers.map((header, index) => (
                <TableHead key={`${header}-${index}`}>{header}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, rowIndex) => (
              <TableRow key={`${String(row[0] ?? "")}-${rowIndex}`}>
                {row.map((cell, cellIndex) => (
                  <TableCell
                    key={cellIndex}
                    className={cellIndex === 0 ? undefined : "tabular-nums"}
                  >
                    {cell}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
