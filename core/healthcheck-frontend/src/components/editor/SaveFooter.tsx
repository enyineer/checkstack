import React from "react";
import { Button, cn } from "@checkstack/ui";
import { AlertTriangle, Check, RotateCcw, X } from "lucide-react";
import type { EditorIssue } from "./editor-sections.logic";
import type { SaveStepResult } from "./save-plan.logic";

export interface SaveFooterProps {
  mode: "create" | "edit";
  /** `describeHealthCheckDraft` lines plus the staged system changes. */
  summary: ReadonlyArray<string>;
  /** The last test's verdict, e.g. "Last test passed." */
  verdictLine?: string;
  issues: ReadonlyArray<EditorIssue>;
  /** Number of systems the check will run on after the save. */
  systemCount: number;
  dirty: boolean;
  saving: boolean;
  /** Results of the last save (one per step), shown until the next save. */
  results: ReadonlyArray<SaveStepResult>;
  /** Why the caller cannot save at all (read-only), or undefined. */
  readOnlyReason?: string;
  onSave: () => void;
  onDiscard: () => void;
  onJump: (anchor: string) => void;
}

/**
 * The editor's sticky footer: what the save will do, what blocks it (with
 * jump links), the one Save and the result of the last save per part.
 * Save is never disabled for a blocker: pressing it explains what to fix.
 */
export function SaveFooter({
  mode,
  summary,
  verdictLine,
  issues,
  systemCount,
  dirty,
  saving,
  results,
  readOnlyReason,
  onSave,
  onDiscard,
  onJump,
}: SaveFooterProps): React.ReactElement {
  const [expanded, setExpanded] = React.useState(false);
  const failed = results.filter((result) => !result.ok);
  const label =
    mode === "edit"
      ? failed.length > 0
        ? "Retry"
        : "Save"
      : systemCount === 0
        ? "Save without running"
        : "Save and start";
  return (
    <div className="sticky bottom-0 z-10 -mx-1 mt-6 rounded-t-lg border border-border bg-card px-4 py-3">
      {results.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Save results">
          {results.map((result) => (
            <li
              key={result.key}
              className={cn("flex items-center gap-1", result.ok ? "text-muted-foreground" : "text-status-down-text")}
            >
              {result.ok ? <Check className="h-3.5 w-3.5" aria-hidden /> : <X className="h-3.5 w-3.5" aria-hidden />}
              {result.label}: {result.ok ? "saved" : (result.message ?? "not saved")}
            </li>
          ))}
        </ul>
      )}
      {issues.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" role="status">
          <span className="flex items-center gap-1 font-medium text-status-down-text">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
            Fix before saving:
          </span>
          {issues.map((issue) => (
            <button
              key={`${issue.anchor}:${issue.message}`}
              type="button"
              className="text-status-down-text underline underline-offset-2 hover:no-underline"
              onClick={() => onJump(issue.anchor)}
            >
              {issue.message}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 text-sm">
          {mode === "create" && systemCount === 0 ? (
            <p className="text-warning">This check will not run until you assign a system.</p>
          ) : (
            <p className="truncate text-muted-foreground">{summary[0] ?? ""}</p>
          )}
          {verdictLine && <p className="text-xs text-muted-foreground">{verdictLine}</p>}
          {summary.length > 1 && (
            <button
              type="button"
              className="text-xs text-muted-foreground underline underline-offset-2"
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? "Hide summary" : "Show summary"}
            </button>
          )}
          {expanded && (
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
              {summary.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
        </div>
        {readOnlyReason && <span className="text-xs text-muted-foreground">{readOnlyReason}</span>}
        {dirty && (
          <Button variant="ghost" onClick={onDiscard} disabled={saving}>
            <RotateCcw className="mr-2 h-4 w-4" aria-hidden />
            Discard
          </Button>
        )}
        <Button onClick={onSave} disabled={saving || readOnlyReason !== undefined} title="Ctrl or Cmd + S">
          {saving ? "Saving..." : label}
        </Button>
      </div>
    </div>
  );
}
