import React from "react";
import {
  ActionCard,
  STEP_SELECTED_CLASS,
  StepBadge,
  StepPanelPortal,
  useMediaQuery,
  useStepPanelItem,
  type ActionCardMenuItem,
  type StepRenderArgs,
  type StepVariableGroup,
} from "@checkstack/ui";
import type { FieldIssue } from "@checkstack/frontend-api";
import type { RequestStep } from "@checkstack/healthcheck-http-common";
import { StepPanelBody } from "./StepPanelBody";
import { issueLine } from "./issues.logic";
import { summarizeRequest } from "./step-model.logic";
import type { StepRunState } from "./trace.logic";

export interface StepCardProps {
  render: StepRenderArgs<RequestStep>;
  steps: readonly RequestStep[];
  idPrefix: string;
  groups: readonly StepVariableGroup[];
  /** Problems of this step; paths start with the step index. */
  issues: readonly FieldIssue[];
  run: StepRunState | undefined;
  stale: boolean;
  /** The host can run a test. */
  canTest: boolean;
  running: boolean;
  runDisabledReason: string | undefined;
  showIssues: boolean;
  disabled: boolean;
  onRename: (name: string) => void;
  onChangeId: (id: string) => void;
  onImportCurl: (imported: RequestStep) => void;
  onRunUpToHere: () => void;
  onOpenResult: () => void;
}

/**
 * One step as a card: `GET /api/me`, its name and the badge of its last run.
 * Selecting it opens the editor in the step panel (a bottom sheet on a phone).
 */
export const StepCard: React.FC<StepCardProps> = ({
  render,
  steps,
  idPrefix,
  groups,
  issues,
  run,
  stale,
  canTest,
  running,
  runDisabledReason,
  showIssues,
  disabled,
  onRename,
  onChangeId,
  onImportCurl,
  onRunUpToHere,
  onOpenResult,
}) => {
  const { step, index, stepKey, dragHandleProps, reorder, onStepChange: onChange, onDelete, onDuplicate } = render;
  const panel = useStepPanelItem({ itemId: `step:${stepKey}`, rowId: stepKey });
  const state = run ?? { status: "notRun" as const };
  // On a phone the header is one narrow line: the badge keeps only its status
  // word, and the "Step N" label, the icon and the drag handle (Move up and
  // Move down do the same) are dropped, so the name and the buttons fit.
  const roomy = useMediaQuery({ query: "(min-width: 640px)" });
  const menu: ActionCardMenuItem[] = [
    ...(canTest && !running && runDisabledReason === undefined
      ? [
          {
            label: "Run up to this step",
            icon: "FlaskConical" as const,
            onClick: onRunUpToHere,
          },
        ]
      : []),
    ...(onDuplicate
      ? [{ label: "Duplicate", icon: "Copy" as const, onClick: onDuplicate }]
      : []),
    ...(disabled
      ? []
      : [
          {
            label: "Delete",
            icon: "Trash" as const,
            variant: "destructive" as const,
            onClick: () => {
              panel.close();
              onDelete();
            },
          },
        ]),
  ];
  return (
    <>
      <ActionCard
        id={stepKey}
        title={step.name || "Unnamed step"}
        summary={summarizeRequest({ step })}
        {...(roomy ? { category: `Step ${index + 1}` } : {})}
        {...(roomy ? { icon: "Globe" as const } : {})}
        onOpenSheet={panel.open}
        actions={menu}
        dragHandleProps={disabled || !roomy ? undefined : dragHandleProps}
        reorder={disabled ? undefined : reorder}
        selected={panel.selected}
        className={panel.selected ? STEP_SELECTED_CLASS : undefined}
        errors={showIssues && issues.length > 0 ? issues.map((issue) => issueLine({ issue: { ...issue, path: issue.path.slice(1) } })) : undefined}
        trailing={
          <StepBadge
            status={state.status}
            {...(!roomy || state.durationMs === undefined ? {} : { durationMs: state.durationMs })}
            {...(!roomy || state.variableCount === undefined ? {} : { variableCount: state.variableCount })}
            {...(state.trace ? { onClick: onOpenResult } : {})}
          />
        }
      />
      <StepPanelPortal item={panel} title={step.name || "Unnamed step"} description={summarizeRequest({ step })}>
        <StepPanelBody
          idPrefix={`${idPrefix}-${stepKey}`}
          steps={steps}
          index={index}
          onChange={onChange}
          onRename={onRename}
          onChangeId={onChangeId}
          onImportCurl={onImportCurl}
          groups={groups}
          issues={issues}
          run={run}
          stale={stale}
          onRunUpToHere={canTest ? onRunUpToHere : undefined}
          runDisabledReason={runDisabledReason}
          running={running}
        />
      </StepPanelPortal>
    </>
  );
};
