import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { LoadingSpinner, QueryBoundary } from "@checkstack/ui";
import {
  UsageReportingApi,
  type ReportLevel,
} from "@checkstack/usage-reporting-common";
import { ReportViewer } from "./ReportViewer";
import { ContributedMetricsList } from "./ContributedMetricsList";

/**
 * The report this instance would send for `level`, built by the backend from
 * the live data (nothing is changed or sent). Shows the same JSON that goes
 * over the wire.
 */
export function ReportPreview({
  level,
}: {
  /** `undefined` previews the current level. */
  level: ReportLevel | undefined;
}): React.ReactElement {
  const client = usePluginClient(UsageReportingApi);
  const query = client.previewReport.useGatedQuery(
    { level },
    // The preview reads live counts: always show a fresh one.
    { gcTime: 0, staleTime: 0 },
  );

  return (
    <QueryBoundary
      query={query}
      resource="the preview"
      loading={
        <div className="flex justify-center py-6">
          <LoadingSpinner />
        </div>
      }
    >
      {(data) => {
        const report = data.report;
        if (!report) {
          return (
            <p className="text-sm text-muted-foreground">
              Reporting is off, so nothing would be sent.
            </p>
          );
        }
        return (
          <div className="space-y-3">
            <ReportViewer report={report} />
            <ContributedMetricsList level={report.level} />
          </div>
        );
      }}
    </QueryBoundary>
  );
}
