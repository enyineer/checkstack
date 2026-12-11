import {
  healthCheckProblem,
  type HealthCheckProblemEvidence as Evidence,
} from "@checkstack/healthcheck-common";
import {
  defineProblemEvidenceRenderer,
  type ProblemEvidenceRendererProps,
} from "@checkstack/problems-common";
import { StatusGlyph, StatusPill, formatRelativeTime } from "@checkstack/ui";
import { statusToKind, statusToLabel } from "../components/healthcheckDisplay.logic";
import {
  evidenceCollectorRows,
  evidenceHeading,
  evidenceSubject,
} from "./problem-evidence.logic";

/**
 * One evidence column of a health-check problem: the run's status, its
 * one-line failure and what each collector reported. The problem page renders
 * it once per moment (open, then latest or close), which gives "then vs now".
 */
export function HealthCheckProblemEvidence({
  evidence,
  moment,
}: ProblemEvidenceRendererProps<Evidence>) {
  const rows = evidenceCollectorRows({ evidence });
  return (
    <div
      className="space-y-3 rounded-md border border-border bg-card p-4"
      data-testid={`hc-evidence-${moment}`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">
          {evidenceHeading({ moment })}
        </p>
        <StatusPill status={statusToKind({ status: evidence.status })} size="sm">
          {statusToLabel({ status: evidence.status })}
        </StatusPill>
      </div>
      <div className="space-y-0.5">
        <p className="text-sm font-medium">{evidenceSubject({ evidence })}</p>
        <p className="text-xs text-muted-foreground">
          Run {formatRelativeTime(new Date(evidence.runAt))}
          {evidence.sourceLabel ? ` · ${evidence.sourceLabel}` : ""}
          {evidence.latencyMs === null ? "" : ` · ${Math.round(evidence.latencyMs)} ms`}
        </p>
      </div>
      {evidence.failure && <p className="text-sm text-destructive">{evidence.failure}</p>}
      {rows.length > 0 && (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li key={row.id} className="text-sm">
              <span className="flex items-center gap-2">
                <StatusGlyph status={row.ok ? "up" : "down"} label={row.ok ? "Passed" : "Failed"} />
                <code className="text-xs">{row.collectorId}</code>
              </span>
              {row.lines.map((line) => (
                <p key={line} className="ml-4 text-xs text-muted-foreground">
                  {line}
                </p>
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The problem page's evidence renderer for health-check problems. */
export const healthCheckProblemEvidence = defineProblemEvidenceRenderer(
  healthCheckProblem,
  HealthCheckProblemEvidence,
);
