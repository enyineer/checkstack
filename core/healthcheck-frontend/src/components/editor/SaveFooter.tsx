import React from "react";
import { Button, cn } from "@checkstack/ui";
import { AlertTriangle, Check, RotateCcw, X } from "lucide-react";
import { saveButtonState, shortenAtWord, type EditorIssue } from "./editor-sections.logic";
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
  /** The test drawer's toggle (narrow screens), kept in reach in this sticky footer. */
  testToggle?: React.ReactNode;
  /** Stick this far above the bottom (the open test drawer's height). */
  bottomOffset?: string;
  /**
   * One row only (the open test drawer below shows the verdict): the save
   * summary moves behind its toggle so the editor keeps its room.
   */
  compact?: boolean;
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
  testToggle,
  bottomOffset,
  compact = false,
}: SaveFooterProps): React.ReactElement {
  const [expanded, setExpanded] = React.useState(false);
  const failed = results.filter((result) => !result.ok);
  const button = saveButtonState({ mode, dirty, failedCount: failed.length, systemCount });
  return (
    <div
      className={cn(
        "sticky bottom-0 z-10 -mx-1 mt-6 rounded-t-lg border border-border bg-card px-4",
        compact ? "py-2" : "py-3",
      )}
      style={bottomOffset ? { bottom: bottomOffset } : undefined}
    >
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
      {expanded && (
        <ul id="hc-save-summary" className="mb-2 list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
          {summary.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 text-sm">
          {mode === "create" && systemCount === 0 ? (
            <p className={cn("text-warning", compact && "truncate")}>This check will not run until you assign a system.</p>
          ) : (
            !expanded && (
              <p className={cn("text-muted-foreground", compact && "truncate")} title={summary[0]}>
                {shortenAtWord({ text: summary[0] ?? "", max: 110 })}
              </p>
            )
          )}
          {verdictLine && !compact && <p className="text-xs text-muted-foreground">{verdictLine}</p>}
          {summary.length > 1 && !compact && (
            <button
              type="button"
              className="text-xs text-muted-foreground underline underline-offset-2"
              aria-expanded={expanded}
              aria-controls="hc-save-summary"
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? "Hide summary" : "Show summary"}
            </button>
          )}
        </div>
        {testToggle}
        {readOnlyReason && <span className="text-xs text-muted-foreground">{readOnlyReason}</span>}
        {dirty && (
          <Button variant="ghost" onClick={onDiscard} disabled={saving}>
            <RotateCcw className="mr-2 h-4 w-4" aria-hidden />
            Discard
          </Button>
        )}
        <Button
          onClick={onSave}
          disabled={saving || readOnlyReason !== undefined || !button.enabled}
          title={button.enabled ? "Ctrl or Cmd + S" : "Nothing changed since the last save"}
        >
          {saving ? "Saving..." : button.label}
        </Button>
      </div>
    </div>
  );
}
