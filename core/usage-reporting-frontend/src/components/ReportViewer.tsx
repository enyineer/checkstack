import React from "react";
import { CodeEditor } from "@checkstack/ui";
import type { UsageReport } from "@checkstack/usage-reporting-common";

/** The report exactly as it is sent (pretty-printed JSON). */
export function formatReport({ report }: { report: UsageReport }): string {
  return JSON.stringify(report, null, 2);
}

/** Read-only JSON view of a usage report. */
export function ReportViewer({
  report,
  maxLines = 28,
}: {
  report: UsageReport;
  /** The view grows with the content up to this many lines, then scrolls. */
  maxLines?: number;
}): React.ReactElement {
  const text = formatReport({ report });
  const lines = Math.min(text.split("\n").length, maxLines);
  return (
    <div className="overflow-hidden rounded-md border border-input bg-card">
      <CodeEditor
        value={text}
        language="json"
        readOnly
        onChange={() => {}}
        minHeight={`${Math.max(120, lines * 20 + 20)}px`}
      />
    </div>
  );
}
