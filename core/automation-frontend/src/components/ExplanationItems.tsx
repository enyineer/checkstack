import React from "react";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";
import type {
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
              <ul className="space-y-0.5">
                {item.clauses.map((clause, clauseIndex) => (
                  <li
                    key={clauseIndex}
                    className="flex flex-wrap items-baseline gap-x-2 font-mono text-[11px]"
                  >
                    <span
                      className={
                        clause.passed === false || clause.error
                          ? "text-destructive"
                          : clause.passed
                            ? "text-success"
                            : "text-muted-foreground"
                      }
                    >
                      {clause.passed === undefined ? "?" : clause.passed ? "holds" : "fails"}
                    </span>
                    <code>{clause.expression}</code>
                    {clause.actual !== undefined && (
                      <span className="text-muted-foreground">
                        actual: {clause.actual}
                      </span>
                    )}
                    {clause.error && (
                      <span className="text-destructive">{clause.error}</span>
                    )}
                  </li>
                ))}
              </ul>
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
