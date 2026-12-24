import React from "react";
import { FlaskConical } from "lucide-react";
import { Button, Panel, Subheading, Tabs, type StepVariableGroup, type TabItem } from "@checkstack/ui";
import type { FieldIssue } from "@checkstack/frontend-api";
import type { RequestStep } from "@checkstack/healthcheck-http-common";
import { AssertionsTab } from "./AssertionsTab";
import { ExtractTab } from "./ExtractTab";
import { RequestTab } from "./RequestTab";
import { StepTraceView } from "./StepTraceView";
import { issuesByTab, type StepTab } from "./issues.logic";
import type { StepRunState } from "./trace.logic";

/**
 * What the step panel shows for one step: the Request / Extract / Assertions
 * tabs, and under them the last run of this step with a "Run up to this
 * step" button. A tab with a problem is marked, and the panel opens on the
 * first tab that has one.
 */
export const StepPanelBody: React.FC<{
  idPrefix: string;
  steps: readonly RequestStep[];
  index: number;
  onChange: (next: RequestStep) => void;
  onRename: (name: string) => void;
  onChangeId: (id: string) => void;
  onImportCurl: (imported: RequestStep) => void;
  groups: readonly StepVariableGroup[];
  /** Problems of this step; paths start with the step index. */
  issues: readonly FieldIssue[];
  run: StepRunState | undefined;
  stale: boolean;
  /** Present when the host can run a test. */
  onRunUpToHere: (() => void) | undefined;
  runDisabledReason: string | undefined;
  running: boolean;
}> = ({
  idPrefix,
  steps,
  index,
  onChange,
  onRename,
  onChangeId,
  onImportCurl,
  groups,
  issues,
  run,
  stale,
  onRunUpToHere,
  runDisabledReason,
  running,
}) => {
  const step = steps[index] as RequestStep;
  const byTab = React.useMemo(() => issuesByTab({ issues }), [issues]);
  const firstWithProblem = (["request", "extract", "assertions"] as const).find(
    (tab) => byTab[tab].length > 0,
  );
  const [tab, setTab] = React.useState<StepTab>(firstWithProblem ?? "request");
  const items: TabItem[] = [
    { id: "request", label: "Request", ...(byTab.request.length > 0 ? { count: { problems: byTab.request.length, problemWord: "to fix" } } : {}) },
    {
      id: "extract",
      label: "Extract",
      count: { total: step.extract?.length ?? 0, problems: byTab.extract.length, problemWord: "to fix" },
    },
    {
      id: "assertions",
      label: "Assertions",
      count: { total: step.assertions?.length ?? 0, problems: byTab.assertions.length, problemWord: "to fix" },
    },
  ];
  return (
    <div className="space-y-4" data-testid={`step-panel-${step.id}`}>
      <Tabs items={items} value={tab} onValueChange={(id) => setTab(id as StepTab)} />
      {tab === "request" && (
        <RequestTab
          idPrefix={idPrefix}
          steps={steps}
          index={index}
          onChange={onChange}
          onRename={onRename}
          onChangeId={onChangeId}
          onImportCurl={onImportCurl}
          groups={groups}
          issues={byTab.request}
        />
      )}
      {tab === "extract" && (
        <ExtractTab idPrefix={idPrefix} step={step} onChange={onChange} issues={byTab.extract} />
      )}
      {tab === "assertions" && (
        <AssertionsTab
          idPrefix={idPrefix}
          step={step}
          onChange={onChange}
          issues={byTab.assertions}
          trace={run?.trace}
          stale={stale}
        />
      )}
      {onRunUpToHere && (
        <Panel as="section" className="space-y-2" aria-label="Last run of this step">
          <div className="flex flex-wrap items-center gap-2">
            <Subheading headingLevel={4}>Last run</Subheading>
            {stale && run?.trace && (
              <span className="text-xs text-muted-foreground">Out of date: the flow changed since.</span>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="ml-auto"
              disabled={running || runDisabledReason !== undefined}
              title={runDisabledReason}
              onClick={onRunUpToHere}
            >
              <FlaskConical className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              Run up to this step
            </Button>
          </div>
          {runDisabledReason && <p className="text-xs text-muted-foreground">{runDisabledReason}</p>}
          {run?.trace ? (
            <StepTraceView trace={run.trace} />
          ) : (
            <p className="text-xs text-muted-foreground">
              Not run yet. Run the flow up to this step to see what was sent and what came back.
            </p>
          )}
        </Panel>
      )}
    </div>
  );
};
