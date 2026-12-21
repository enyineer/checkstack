import React from "react";
import type { FlowIssue } from "@checkstack/voice-common";

/**
 * Every problem of the flow in one list. A problem that belongs to a node is a
 * button that takes you to that node. Save stays blocked while this lists any.
 */
export function IssueSummary({
  issues,
  onFocusNode,
}: {
  issues: readonly FlowIssue[];
  onFocusNode: (args: { nodeId: string }) => void;
}): React.ReactElement {
  return (
    <ul className="space-y-1 rounded-md border border-border bg-card px-3 py-2" aria-label="Problems in this flow">
      {issues.map((issue, index) => (
        <li
          key={`${issue.code}-${issue.nodeId ?? ""}-${issue.port ?? ""}-${index}`}
          role="alert"
          className="text-sm text-destructive"
        >
          {issue.nodeId === undefined ? (
            issue.message
          ) : (
            <button
              type="button"
              className="text-left underline-offset-2 hover:underline focus-visible:underline"
              onClick={() => onFocusNode({ nodeId: issue.nodeId! })}
            >
              {issue.message}
            </button>
          )}
        </li>
      ))}
      {issues.length === 0 && (
        <li className="text-sm text-muted-foreground">No problems found.</li>
      )}
    </ul>
  );
}
