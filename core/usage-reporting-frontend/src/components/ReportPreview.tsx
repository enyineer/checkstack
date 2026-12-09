import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { LoadingSpinner, QueryErrorState } from "@checkstack/ui";
import {
  UsageReportingApi,
  type ReportLevel,
} from "@checkstack/usage-reporting-common";
import { ReportViewer } from "./ReportViewer";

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
  const query = client.previewReport.useQuery(
    { level },
    // The preview reads live counts: always show a fresh one.
    { gcTime: 0, staleTime: 0 },
  );

  if (query.isLoading) {
    return (
      <div className="flex justify-center py-6">
        <LoadingSpinner />
      </div>
    );
  }
  if (query.error) {
    return (
      <QueryErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
        resource="the preview"
      />
    );
  }
  const report = query.data?.report;
  if (!report) {
    return (
      <p className="text-sm text-muted-foreground">
        Reporting is off, so nothing would be sent.
      </p>
    );
  }
  return <ReportViewer report={report} />;
}
