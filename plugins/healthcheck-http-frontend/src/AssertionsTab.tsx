import React from "react";
import { FormError } from "@checkstack/ui";
import type { FieldIssue } from "@checkstack/frontend-api";
import { useCollectorEditorHost } from "@checkstack/healthcheck-common";
import type { RequestStep } from "@checkstack/healthcheck-http-common";
import { useFlowEditor } from "./flow-context";
import { STEP_ASSERTABLE, assertionsToRules, rulesToAssertions } from "./assertions.logic";
import { ruleSampleForStep, type TraceStep } from "./trace.logic";

/**
 * The Assertions tab: the same rule rows the health check editor uses for its
 * rules, on this step's response. A step with no rule must answer 2xx or 3xx.
 */
export const AssertionsTab: React.FC<{
  idPrefix: string;
  step: RequestStep;
  onChange: (next: RequestStep) => void;
  issues: readonly FieldIssue[];
  /** This step's trace from the last test, to show each rule's verdict. */
  trace: TraceStep | undefined;
  stale: boolean;
}> = ({ idPrefix, step, onChange, issues, trace, stale }) => {
  const host = useCollectorEditorHost();
  const { disabled } = useFlowEditor();
  const assertions = React.useMemo(() => step.assertions ?? [], [step.assertions]);
  const rules = React.useMemo(() => assertionsToRules({ assertions }), [assertions]);
  const values = ruleSampleForStep({ step: trace });
  const RuleEditor = host?.RuleEditor;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Rules this step&apos;s response must satisfy. With no rule, the step must answer 2xx or 3xx.
      </p>
      {RuleEditor ? (
        <RuleEditor
          flat
          idPrefix={`${idPrefix}-rules`}
          assertable={STEP_ASSERTABLE}
          value={rules}
          readOnly={disabled}
          showAllIssues={host.showAllIssues}
          {...(values ? { sample: { values, stale } } : {})}
          onChange={(next) => {
            const nextAssertions = rulesToAssertions({ rules: next });
            const { assertions: _drop, ...rest } = step;
            onChange(nextAssertions.length === 0 ? rest : { ...rest, assertions: nextAssertions });
          }}
        />
      ) : (
        <p className="rounded-md border border-dashed border-border bg-card p-3 text-xs text-muted-foreground">
          {assertions.length === 0
            ? "No rules."
            : `${assertions.length} rule${assertions.length === 1 ? "" : "s"}.`}{" "}
          Rules are edited inside the health check editor.
        </p>
      )}
      {issues.map((issue) => (
        <FormError key={`${issue.path.join(".")}:${issue.message}`} className="text-xs">
          {issue.message}
        </FormError>
      ))}
    </div>
  );
};
