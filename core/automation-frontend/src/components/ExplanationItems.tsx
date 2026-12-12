import React from "react";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";
import type {
  ExplanationClause,
  ExplanationItem,
  ExplanationTone,
} from "@checkstack/automation-common";
import { cn } from "@checkstack/ui";

const TONE_ICON: Record<
  ExplanationTone,
  { icon: React.ComponentType<{ className?: string }>; className: string; label: string }
> = {
  ok: { icon: CheckCircle2, className: "text-success", label: "OK" },
  info: { icon: Info, className: "text-muted-foreground", label: "Info" },
  warn: { icon: AlertTriangle, className: "text-warning", label: "Warning" },
  error: { icon: XCircle, className: "text-destructive", label: "Problem" },
};

/**
 * Left margin per nesting level of a structured condition (level 1 sits
 * directly under its group's guide line). Deeper levels share the last step.
 */
const INDENT_CLASS = ["", "", "ml-4", "ml-8", "ml-12", "ml-16"] as const;

function clauseVerdict(clause: ExplanationClause): {
  label: string;
  className: string;
} {
  if (clause.passed === false || clause.error) {
    return {
      label: clause.passed === undefined ? "?" : "fails",
      className: "text-destructive",
    };
  }
  if (clause.passed) return { label: "holds", className: "text-success" };
  return { label: "?", className: "text-muted-foreground" };
}

/**
 * Filter / condition parts with their verdict and actual value. Parts of a
 * structured condition carry a `depth`: all / any / not groups head their
 * children, which are indented beneath them with a guide line.
 */
export const ClauseList: React.FC<{
  clauses: readonly ExplanationClause[];
}> = ({ clauses }) => (
  <ul className="space-y-0.5" data-testid="explanation-clauses">
    {clauses.map((clause, clauseIndex) => {
      const verdict = clauseVerdict(clause);
      const depth = clause.depth ?? 0;
      return (
        <li
          key={clauseIndex}
          className={cn(
            "space-y-0.5 font-mono text-[11px]",
            depth > 0 && "border-l border-border pl-2",
            INDENT_CLASS[Math.min(depth, INDENT_CLASS.length - 1)],
          )}
          data-depth={depth}
        >
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className={verdict.className}>{verdict.label}</span>
            <code>{clause.expression}</code>
            {clause.actual !== undefined && (
              <span className="text-muted-foreground">
                actual: {clause.actual}
              </span>
            )}
            {clause.expected !== undefined && (
              <span className="text-muted-foreground">
                expected: {clause.expected}
              </span>
            )}
            {clause.error && (
              <span className="text-destructive">{clause.error}</span>
            )}
          </div>
          {clause.detail && (
            <p className="font-sans text-xs text-muted-foreground">
              {clause.detail}
            </p>
          )}
        </li>
      );
    })}
  </ul>
);

/**
 * Ordered list of plain-language explanation items (run page, event check).
 * Each item shows what happened, why, what to try, and - for filters and
 * conditions - every part with the value it actually had.
 */
export const ExplanationItems: React.FC<{ items: readonly ExplanationItem[] }> = ({
  items,
}) => (
  <ol className="space-y-2" data-testid="explanation-items">
    {items.map((item, index) => {
      const tone = TONE_ICON[item.tone];
      const Icon = tone.icon;
      return (
        <li
          key={`${item.kind}-${item.actionPath ?? ""}-${index}`}
          className="flex gap-2 rounded border border-border bg-surface p-2"
          data-tone={item.tone}
        >
          <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", tone.className)} aria-label={tone.label} />
          <div className="min-w-0 flex-1 space-y-1 text-sm">
            <p className="font-medium">{item.title}</p>
            {item.detail && (
              <p className="text-xs text-muted-foreground whitespace-pre-wrap">
                {item.detail}
              </p>
            )}
            {item.clauses && item.clauses.length > 0 && (
              <ClauseList clauses={item.clauses} />
            )}
            {item.suggestion && (
              <p className="text-xs">
                <span className="font-medium">Try: </span>
                {item.suggestion}
              </p>
            )}
          </div>
        </li>
      );
    })}
  </ol>
);
