import React, { useState } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { APP_DOC_SLUGS, docsPath } from "@checkstack/common";
import {
  NavigationApi,
  findabilitySettings,
  type FindabilityReport,
} from "@checkstack/navigation-common";
import {
  Button,
  useConfirm,
  EmptyState,
  LoadingSpinner,
  QueryBoundary,
  SegmentedControl,
  SettingsForm,
  SettingsPageLayout,
  SettingsSection,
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
 * Settings > Platform > Findability: the admin opt-in for on-instance
 * findability telemetry (default off) and its aggregate report.
 */
export function FindabilitySettingsPage(): React.ReactElement {
  return (
    <SettingsPageLayout title="Findability">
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
    toast: { ok: "Findability settings saved", fail: "Could not save the settings" },
  });
  const clear = client.clearFindabilityData.useMutation({
    toast: { ok: (result) => `Deleted ${result.deletedRows} counter row(s)`, fail: "Could not delete the data" },
  });
  const confirm = useConfirm();
  const requestClear = async () => {
    const confirmed = await confirm({
      title: "Delete collected data?",
      description:
        "Every findability counter is deleted. The settings stay as they are. This cannot be undone.",
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (confirmed) clear.mutate({});
  };


  return (
    <SettingsSection
      id="collection"
      title="Collection"
      description={
        <>
          Aggregate counters only: no user, no session, no raw URL. Everything
          stays on this instance.{" "}
          <a
            className="underline"
            href={docsPath(APP_DOC_SLUGS.findabilityTelemetry)}
          >
            What is collected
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
          Delete collected data
        </Button>
      }
    >
      <QueryBoundary
        query={settings}
        resource="the collection settings"
        loading={<LoadingSpinner />}
      >
        {(current) => (
          <SettingsForm
            id="field-findability-collection"
            settings={findabilitySettings}
            value={current}
            onSave={(value) => update.mutateAsync(value)}
            saving={update.isPending}
            saveLabel="Save collection settings"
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
      description="Aggregate counts for the selected window."
      actions={
        <SegmentedControl
          options={WINDOW_OPTIONS}
          value={reportWindow}
          onValueChange={setReportWindow}
          ariaLabel="Report window"
          size="sm"
        />
      }
    >
      <QueryBoundary query={report} resource="the report" loading={<LoadingSpinner />}>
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
            ? "Counters arrive in batches about once a minute while people use the app."
            : "Collection is off. Turn it on above to start counting."
        }
      />
    );
  }

  return (
    <div className="space-y-6 text-sm">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Total label="Page views" value={totals.pageViews} />
        <Total label="Searches that navigated" value={totals.searchNavigations} />
        <Total label="Searches abandoned" value={totals.searchesAbandoned} />
        <Total label="Searches without results" value={totals.searchesWithoutResults} />
        <Total label="Dead ends" value={totals.deadEnds} />
      </dl>

      <ReportTable
        title="Top dead ends"
        headers={["Page", "Not found", "Quick back", "Empty state exits", "Views"]}
        rows={report.deadEnds.map((row) => [
          row.pathPattern === "" ? label(row.routeId) : `${row.pathPattern} (not found)`,
          row.notFound,
          row.bounces,
          row.emptyStateExits,
          row.pageViews,
        ])}
      />
      <ReportTable
        title="Slowest to reach"
        headers={["Page", "From home", "Samples", "From app start", "Samples"]}
        rows={report.slowestToReach.map((row) => [
          label(row.routeId),
          formatReachTime(row.avgMsFromHome),
          row.samplesFromHome,
          formatReachTime(row.avgMsFromStart),
          row.samplesFromStart,
        ])}
      />
      <ReportTable
        title="Where searches led"
        headers={["Page", "Searches"]}
        rows={report.searchDestinations.map((row) => [label(row.routeId), row.count])}
      />
      <ReportTable
        title="Searches that led nowhere"
        headers={["Search term", "Without results", "Abandoned"]}
        rows={report.searchesLedNowhere.map((row) => [
          row.term === "" ? "(terms not kept)" : row.term,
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
  return (
    <div className="rounded-md border border-border bg-surface p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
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
      <h3 className="font-semibold text-foreground">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-muted-foreground">Nothing recorded.</p>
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
