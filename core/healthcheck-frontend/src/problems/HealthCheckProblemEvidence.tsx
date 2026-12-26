import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/healthcheck-common";
import {
  healthCheckProblem,
  storedRuleText,
  type HealthCheckProblemEvidence as Evidence,
} from "@checkstack/healthcheck-common";
import {
  defineProblemEvidenceRenderer,
  type ProblemEvidenceRendererProps,
} from "@checkstack/problems-common";
import { DefinitionName, FormError, StatusGlyph, StatusBadge, formatRelativeTime } from "@checkstack/ui";
import {
  checkStatusWord,
  statusToKind,
} from "../components/healthcheckDisplay.logic";
import { RESULT_VERDICT_WORD } from "@checkstack/common";
import {
  evidenceCollectorRows,
  evidenceSubject,
} from "./problem-evidence.logic";

const scope = extensionScope({ plugin: pluginMetadata });

/**
 * One evidence column of a health-check problem: the run's status, its
 * one-line failure and what each collector reported. The problem page renders
 * it once per moment (open, then latest or close), which gives "then vs now".
 * The page already heads and frames each column (the moment it shows),
 * so this renders neither its own heading nor its own card.
 */
export function HealthCheckProblemEvidence({
  evidence,
  moment,
}: ProblemEvidenceRendererProps<Evidence>) {
  const rows = evidenceCollectorRows({ evidence });
  return (
    <div className="space-y-3" data-testid={`hc-evidence-${moment}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-0.5">
          <p className="text-sm font-medium">{evidenceSubject({ evidence })}</p>
          <p className="text-xs text-muted-foreground">
            Run {formatRelativeTime(new Date(evidence.runAt))}
            {evidence.sourceLabel ? ` · ${evidence.sourceLabel}` : ""}
            {evidence.latencyMs === null
              ? ""
              : ` · ${Math.round(evidence.latencyMs)} ms`}
          </p>
        </div>
        <StatusBadge
          status={statusToKind({ status: evidence.status })}
          size="sm"
          label={checkStatusWord({ status: evidence.status })}
        />
      </div>
      {evidence.failure && (
        <FormError role="note">{storedRuleText({ text: evidence.failure })}</FormError>
      )}
      {rows.length > 0 && (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li key={row.id} className="text-sm">
              <span className="flex items-center gap-2">
                <StatusGlyph
                  status={row.ok ? "up" : "down"}
                  label={
                    row.ok
                      ? RESULT_VERDICT_WORD.passed
                      : RESULT_VERDICT_WORD.failed
                  }
                />
                <span>
                  <DefinitionName namespace="collector" id={row.collectorId} />
                  {row.ordinal ? ` #${row.ordinal}` : ""}
                </span>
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
export const healthCheckProblemEvidence = defineProblemEvidenceRenderer({
  scope,
  kind: healthCheckProblem,
  component: HealthCheckProblemEvidence,
});
