import React, { useState } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { APP_DOC_SLUGS, docsPath } from "@checkstack/common";
import {
  NavigationApi,
  type FindabilityReport,
  type FindabilitySettings,
} from "@checkstack/navigation-common";
import {
  Button,
  ConfirmationModal,
  EmptyState,
  Label,
  LoadingSpinner,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsPageLayout,
  SettingsSection,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Toggle,
  toastError,
  useToast,
} from "@checkstack/ui";
import { useRoutes } from "../hooks";
import {
  REPORT_WINDOWS,
  RETENTION_CHOICES,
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
  const toast = useToast();
  const settings = client.getFindabilitySettings.useQuery();
  const update = client.setFindabilitySettings.useMutation({
    onError: (error) => toastError(toast, "Could not save the setting", error),
  });
  const clear = client.clearFindabilityData.useMutation({
    onSuccess: (result) =>
      toast.success(`Deleted ${result.deletedRows} counter row(s)`),
    onError: (error) => toastError(toast, "Could not delete the data", error),
  });
  const [confirmClear, setConfirmClear] = useState(false);

  const save = (patch: Partial<FindabilitySettings>) => update.mutate(patch);
  const current = settings.data;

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
          variant="outline"
          size="sm"
          onClick={() => setConfirmClear(true)}
          disabled={clear.isPending}
        >
          Delete collected data
        </Button>
      }
    >
      {current === undefined ? (
        <LoadingSpinner />
      ) : (
        <div className="space-y-4 text-sm">
          <SettingRow
            label="Collect findability telemetry"
            hint="Off by default. While off, browsers send nothing."
          >
            <Toggle
              checked={current.enabled}
              onCheckedChange={(enabled) => save({ enabled })}
              disabled={update.isPending}
              aria-label="Collect findability telemetry"
            />
          </SettingRow>
          <SettingRow
            label="Keep normalized search terms"
            hint="Lowercased, numbers masked, cut to 48 characters. Off: search counts are kept per page only."
          >
            <Toggle
              checked={current.recordSearchTerms}
              onCheckedChange={(recordSearchTerms) =>
                save({ recordSearchTerms })
              }
              disabled={update.isPending}
              aria-label="Keep normalized search terms"
            />
          </SettingRow>
          <SettingRow
            label="Retention"
            hint="Daily counters older than this are deleted."
          >
            <Select
              value={String(current.retentionDays)}
              onValueChange={(value) => save({ retentionDays: Number(value) })}
              disabled={update.isPending}
            >
              <SelectTrigger className="w-32" aria-label="Retention">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RETENTION_CHOICES.map((days) => (
                  <SelectItem key={days} value={String(days)}>
                    {days} days
                  </SelectItem>
                ))}
                {RETENTION_CHOICES.includes(current.retentionDays) ? undefined : (
                  <SelectItem value={String(current.retentionDays)}>
                    {current.retentionDays} days
                  </SelectItem>
                )}
              </SelectContent>
            </Select>
          </SettingRow>
        </div>
      )}
      <ConfirmationModal
        isOpen={confirmClear}
        onClose={() => setConfirmClear(false)}
        onConfirm={() => {
          clear.mutate({});
          setConfirmClear(false);
        }}
        title="Delete collected data?"
        message="Every findability counter is deleted. The settings stay as they are. This cannot be undone."
        confirmText="Delete"
        variant="danger"
        isLoading={clear.isPending}
      />
    </SettingsSection>
  );
}

function SettingRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 space-y-0.5">
        <Label>{label}</Label>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      {children}
    </div>
  );
}

const WINDOW_OPTIONS = REPORT_WINDOWS.map((value) => ({
  value,
  label: `${value} days`,
}));

function ReportSection(): React.ReactElement {
  const client = usePluginClient(NavigationApi);
  const [reportWindow, setReportWindow] = useState<ReportWindow>("30");
  const report = client.getFindabilityReport.useQuery({ days: Number(reportWindow) });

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
      {report.data === undefined ? (
        <LoadingSpinner />
      ) : (
        <ReportBody report={report.data} />
      )}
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
        headers={["Page", "From Home", "Samples", "From app start", "Samples"]}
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
              <TableRow key={`${String(row[0])}-${rowIndex}`}>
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
