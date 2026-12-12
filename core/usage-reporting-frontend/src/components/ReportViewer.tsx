import React from "react";
import { ResultValue } from "@checkstack/ui";
import type { UsageReport } from "@checkstack/usage-reporting-common";

/**
 * Read-only view of a usage report: the shared value tree (filter, copy,
 * keyboard navigation), with a Raw toggle that shows the JSON exactly as it is
 * sent.
 */
export function ReportViewer({ report }: { report: UsageReport }): React.ReactElement {
  return <ResultValue value={report} label="Usage report" hideLabel />;
}
