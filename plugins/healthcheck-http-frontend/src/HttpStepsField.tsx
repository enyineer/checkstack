import React from "react";
import { FlaskConical, Loader } from "lucide-react";
import {
  Button,
  StepBadge,
  StepList,
  StepPanelLayout,
  StepPanelProvider,
  StepTestDrawer,
  StepVariablesPanel,
  usePerformance,
  useOpenStepHere,
  useStepList,
} from "@checkstack/ui";
import type { FieldRendererProps } from "@checkstack/frontend-api";
import { useCollectorEditorHost } from "@checkstack/healthcheck-common";
import { MAX_FLOW_STEPS, type FlowStep, type RequestStep } from "@checkstack/healthcheck-http-common";
import { AddStep } from "./AddStep";
import { SecretsAdvanced } from "./SecretsAdvanced";
import { StepCard } from "./StepCard";
import { StepTraceView } from "./StepTraceView";
import { FlowEditorProvider, type FlowEditorContextValue } from "./flow-context";
import { createFlowCompletionProvider } from "./completion.logic";
import { applyCurlToStep } from "./curl.logic";
import {
  clientIssues,
  groupIssuesByStep,
  issueLine,
  mergeIssues,
} from "./issues.logic";
import { envReference, mapSecret, pruneSecretEnv, referencedEnvNames, type SecretEnv } from "./secrets.logic";
import {
  duplicateStep,
  newRequestStep,
  renameStep,
  renameStepId,
  stepVariableGroups,
  variableGroupsBefore,
} from "./step-model.logic";
import {
  describeFlowOutcome,
  parseTrace,
  stepRunStates,
  traceVariableValues,
} from "./trace.logic";

/** The step panel docks only when the editor column is this wide; narrower, it is a bottom sheet. */
const DOCK_MIN_WIDTH = 820;

const PANEL_STORAGE_KEY = "checkstack.healthcheck.http-flow-panel";

const EMPTY_NAMES: readonly string[] = [];

/** Stored steps typed as the editor edits them (the only step kind today is a request). */
const asRequests = (steps: readonly FlowStep[] | undefined): RequestStep[] =>
  (steps ?? []).filter((step): step is RequestStep => step.type === "request");

const FlowEditor: React.FC<FieldRendererProps<FlowStep[]>> = ({
  id,
  value,
  onChange,
  onFormChange,
  formValues,
  issues: hostIssues,
  disabled = false,
  secretNames = EMPTY_NAMES,
  completionProvider: hostCompletion,
  reportIssues,
}) => {
  const { isLowPower } = usePerformance();
  const host = useCollectorEditorHost();
  const steps = React.useMemo(() => asRequests(value), [value]);
  const secretEnv = formValues.secretEnv as SecretEnv | undefined;

  // The secret mapping the next commit starts from. Picking a secret adds to
  // it before the field text changes, and the commit writes both together.
  const secretEnvRef = React.useRef(secretEnv);
  secretEnvRef.current = secretEnv;

  const commit = React.useCallback(
    (next: RequestStep[]) => {
      const pruned = pruneSecretEnv({
        before: steps,
        after: next,
        secretEnv: secretEnvRef.current,
      });
      secretEnvRef.current = pruned;
      if (onFormChange) onFormChange({ patch: { steps: next, secretEnv: pruned } });
      else onChange(next);
    },
    [onChange, onFormChange, steps],
  );

  const list = useStepList<RequestStep>({
    steps,
    onChange: commit,
    keyPrefix: "http-step",
    noun: "Step",
    cloneStep: ({ index }) => duplicateStep({ steps, index }),
    getLabel: ({ step }) => step.name,
  });

  const test = host?.test;
  const traceText = test?.values?.trace;
  const trace = React.useMemo(
    () => parseTrace({ values: traceText === undefined ? undefined : { trace: traceText } }),
    [traceText],
  );
  const running = test?.running ?? false;
  const runStates = stepRunStates({ steps, trace, running });
  const variableValues = React.useMemo(() => traceVariableValues({ trace }), [trace]);
  const stale = test?.stale ?? false;
  const outcome = describeFlowOutcome({ values: test?.values });

  const ownIssues = React.useMemo(() => clientIssues({ steps, secretEnv }), [steps, secretEnv]);
  const issues = React.useMemo(
    () => mergeIssues({ lists: [hostIssues, ownIssues] }),
    [hostIssues, ownIssues],
  );
  // Tell the form what only this editor can see (references to later steps,
  // duplicate ids, secrets nothing maps), so Save is blocked until it is fixed.
  // `ownIssues` is a new array every edit; the form ignores a repeat.
  React.useEffect(() => {
    reportIssues?.(ownIssues);
  }, [reportIssues, ownIssues]);
  React.useEffect(
    () => () => {
      reportIssues?.([]);
    },
    [reportIssues],
  );
  const { byStep, flow: flowIssues } = React.useMemo(() => groupIssuesByStep({ issues }), [issues]);
  const showIssues = host?.showAllIssues ?? true;

  const [resultStepKey, setResultStepKey] = React.useState<string | undefined>();
  const openHere = useOpenStepHere();

  const readRef = React.useRef({ steps, variableValues, secretEnv });
  readRef.current = { steps, variableValues, secretEnv };
  const flowContext = React.useMemo<FlowEditorContextValue>(
    () => ({
      secretNames,
      canInsertSecrets: onFormChange !== undefined,
      referenceSecret: ({ secretName }) => {
        const mapped = mapSecret({ secretEnv: secretEnvRef.current, secretName });
        secretEnvRef.current = mapped.secretEnv;
        return envReference({ envName: mapped.envName });
      },
      completionFor: ({ index }) =>
        createFlowCompletionProvider({
          ...(hostCompletion ? { host: hostCompletion } : {}),
          read: () => ({
            groups: variableGroupsBefore({ steps: readRef.current.steps, index }),
            values: readRef.current.variableValues,
            envNames: [
              ...new Set([
                ...Object.keys(readRef.current.secretEnv ?? {}),
                ...Object.keys(secretEnvRef.current ?? {}),
              ]),
            ],
          }),
        }),
      disabled,
    }),
    [secretNames, onFormChange, disabled, hostCompletion],
  );

  const addStep = (step: RequestStep) => {
    const key = list.append(step);
    openHere({ itemId: `step:${key}`, rowId: key });
  };

  const runDisabledReason = test
    ? test.canRun
      ? undefined
      : (test.disabledReason ?? "Test now is not available yet.")
    : undefined;
  const resultIndex = resultStepKey === undefined ? -1 : list.keys.indexOf(resultStepKey);
  const resultStep = resultIndex === -1 ? undefined : steps[resultIndex];
  const resultRun = resultStep ? runStates.get(resultStep.id) : undefined;

  return (
    <FlowEditorProvider value={flowContext}>
      <div className="space-y-3" data-testid={`${id}-http-steps`}>
        {test && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border bg-card px-3 py-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={disabled || running || !test.canRun || steps.length === 0}
              title={runDisabledReason}
              onClick={() => test.runTest()}
            >
              {running ? (
                <Loader
                  className={isLowPower ? "mr-1.5 h-3.5 w-3.5" : "mr-1.5 h-3.5 w-3.5 animate-spin"}
                  aria-hidden
                />
              ) : (
                <FlaskConical className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              )}
              {running ? "Testing..." : "Test flow"}
            </Button>
            <p className="min-w-0 flex-1 text-xs text-muted-foreground" role="status">
              {runDisabledReason ??
                (test.error
                  ? `The test could not run: ${test.error}`
                  : outcome
                    ? `${outcome}${stale ? " (out of date: the flow changed since)" : ""}`
                    : "Runs every step once, without saving.")}
            </p>
          </div>
        )}

        {flowIssues.length > 0 && showIssues && (
          <ul className="space-y-1" aria-label="Problems with the flow">
            {flowIssues.map((issue) => (
              <li key={issue.message} className="text-sm text-destructive">
                <span role="alert">{issueLine({ issue })}</span>
              </li>
            ))}
          </ul>
        )}

        <StepList
          list={list}
          disabled={disabled}
          emptyState={
            <div className="rounded-md border border-dashed border-border bg-card p-4 text-sm">
              <p className="font-medium">This flow has no steps yet.</p>
              <p className="mt-1 text-muted-foreground">
                Add the first request, for example a login, then use what it returns in the next step.
              </p>
              <div className="mt-3">
                <AddStep
                  steps={steps}
                  disabled={disabled}
                  variant="primary"
                  label="Add the first step"
                  onAddBlank={() => addStep(newRequestStep({ steps }))}
                  onAddImported={addStep}
                />
              </div>
            </div>
          }
          renderStep={(render) => {
            const step = render.step;
            return (
              <StepCard
                render={render}
                steps={steps}
                idPrefix={id}
                groups={variableGroupsBefore({ steps, index: render.index })}
                issues={byStep.get(render.index) ?? []}
                run={runStates.get(step.id)}
                stale={stale}
                canTest={test !== undefined}
                running={running}
                runDisabledReason={runDisabledReason}
                showIssues={showIssues}
                disabled={disabled}
                onRename={(name) => commit(renameStep({ steps, index: render.index, name }))}
                onChangeId={(nextId) => commit(renameStepId({ steps, index: render.index, id: nextId }))}
                onImportCurl={(imported) =>
                  commit(applyCurlToStep({ steps, index: render.index, imported }))
                }
                onRunUpToHere={() => test?.runTest({ upToStepId: step.id })}
                onOpenResult={() => setResultStepKey(render.stepKey)}
              />
            );
          }}
        />

        {steps.length > 0 && (
          <AddStep
            steps={steps}
            disabled={disabled || steps.length >= MAX_FLOW_STEPS}
            onAddBlank={() => addStep(newRequestStep({ steps }))}
            onAddImported={addStep}
          />
        )}

        {steps.some((step) => (step.extract?.length ?? 0) > 0) && (
          <StepVariablesPanel groups={stepVariableGroups({ steps })} values={variableValues} />
        )}

        <SecretsAdvanced secretEnv={secretEnv} steps={steps} />
        {referencedEnvNames({ steps }).size > 0 && onFormChange === undefined && (
          <p className="text-xs text-muted-foreground">Secrets cannot be changed in this form.</p>
        )}
      </div>

      <StepTestDrawer
        variant="drawer"
        open={resultStep !== undefined}
        onOpenChange={(open) => {
          if (!open) setResultStepKey(undefined);
        }}
        title={resultStep?.name ?? "Step result"}
        description={
          stale ? "From the last test. The flow changed since." : "From the last test of this flow."
        }
        status={
          resultRun ? (
            <StepBadge
              status={resultRun.status}
              {...(resultRun.durationMs === undefined ? {} : { durationMs: resultRun.durationMs })}
              {...(resultRun.variableCount === undefined ? {} : { variableCount: resultRun.variableCount })}
            />
          ) : undefined
        }
        actions={
          resultStep && test ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={running || runDisabledReason !== undefined}
              onClick={() => test.runTest({ upToStepId: resultStep.id })}
            >
              <FlaskConical className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              Run up to this step
            </Button>
          ) : undefined
        }
        result={resultRun?.trace ? <StepTraceView trace={resultRun.trace} /> : undefined}
        testId="http-step-result"
      />
    </FlowEditorProvider>
  );
};

/**
 * The step editor of an HTTP flow: cards for the steps, a panel (a bottom
 * sheet on a phone) with the Request, Extract and Assertions tabs, the
 * variables of the flow and the secrets it uses. It replaces the JSON editor
 * of the `steps` field; the stored value is the same plain JSON.
 */
export const HttpStepsField: React.FC<FieldRendererProps<FlowStep[]>> = (props) => (
  <StepPanelProvider>
    <StepPanelLayout storageKey={PANEL_STORAGE_KEY} dockMinWidth={DOCK_MIN_WIDTH}>
      <FlowEditor {...props} />
    </StepPanelLayout>
  </StepPanelProvider>
);
