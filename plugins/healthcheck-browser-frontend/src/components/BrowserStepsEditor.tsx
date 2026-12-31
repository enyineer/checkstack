import React from "react";
import { countLabel } from "@checkstack/common";
import {
  ActionCard,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  StepBadge,
  StepList,
  StepTypePicker,
  createFlowCompletionProvider,
  useIsMobile,
  useStepList,
  FormError,
} from "@checkstack/ui";
import type { FieldCompletionProvider, FieldIssue } from "@checkstack/frontend-api";
import {
  describeStep,
  stepLabel,
  type BrowserStep,
  type BrowserStepType,
  type Locator,
  type RecorderImportResult,
  type Target,
} from "@checkstack/healthcheck-browser-common";
import { stepTimeNotes, type CollectorTestState } from "@checkstack/healthcheck-common";
import { FileDown, FlaskConical, Plus, Upload } from "lucide-react";
import {
  cardStatus,
  parseBrowserRun,
  pictureOf,
  screenshotOf,
  traceById,
  variableValues,
  type PageSnapshot,
  type StepScreenshot,
} from "../logic/browser-run.logic";
import { prepareExport } from "../logic/export-recording.logic";
import { envNameProblem, rebind, readRecording, type SecretBinding } from "../logic/import-review.logic";
import { replacePrimary } from "../logic/locator-edit.logic";
import { cloneStep, makeStep, newStepId, stepPickerOptions, stepTypeInfo } from "../logic/step-catalog.logic";
import { issuesByStep, variableGroupsBefore } from "../logic/step-issues.logic";
import { toLocator } from "../logic/suggestion.logic";
import { ExportDialog } from "./ExportDialog";
import { ImportReviewSheet, type ImportApplied, type ImportMode } from "./ImportReviewSheet";
import { RecordingOnramp } from "./RecordingOnramp";
import { SnapshotPicker } from "./SnapshotPicker";
import { StepPanelBody } from "./StepPanelBody";
import { StepResultDrawer } from "./StepResultDrawer";
import { UnavailableNotice } from "./UnavailableNotice";
import type { PickOnPage } from "./TargetEditor";

type Imported = Extract<RecorderImportResult, { ok: true }>;

export interface BrowserStepsEditorProps {
  steps: readonly BrowserStep[] | undefined;
  /** Replace the steps (and, when given, the secret mapping) in ONE edit. */
  onEdit: (next: { steps: BrowserStep[]; secretEnv?: Record<string, string> }) => void;
  secretEnv: Readonly<Record<string, string>>;
  secretNames: readonly string[];
  /** Validation problems inside the steps (paths start with the step index). */
  issues: readonly FieldIssue[];
  /** The check item's id (the run's captures are keyed by it). */
  itemId: string;
  /** What the page's Test now offers; absent where there is none (stories, read-only). */
  test?: CollectorTestState;
  /** Why this server cannot run browser checks. */
  unavailableReason?: string;
  /** The form's template completion (`{{ environment.x }}`), offered next to the steps' own. */
  hostCompletion?: FieldCompletionProvider;
  /** Name of the check, used for the exported file. */
  title?: string;
  /** The check's device preset (`desktop`, `mobile`, ...): the exported recording's viewport. */
  device?: unknown;
  /** The check's time limits, in milliseconds: a step that cannot use its time is named. */
  limits?: { check?: number; step?: number };
  disabled?: boolean;
}

const EMPTY_STEPS: readonly BrowserStep[] = [];
const EMPTY_ISSUES = new Map<number, string[]>();

/** The picker needs a step before the one being edited, and a Test now that can run. */
function pickAvailability({
  index,
  steps,
  test,
  unavailableReason,
}: {
  index: number;
  steps: readonly BrowserStep[];
  test: CollectorTestState | undefined;
  unavailableReason: string | undefined;
}): { available: boolean; reason?: string } {
  if (unavailableReason) return { available: false, reason: unavailableReason };
  if (!test) return { available: false, reason: "Testing is not available here." };
  if (index === 0 || !steps[index - 1]) {
    return { available: false, reason: "Add a step that opens the page before this one, then pick on it." };
  }
  if (!test.canRun) return { available: false, reason: test.disabledReason ?? "Test now is not possible yet." };
  return { available: true };
}

/** A step's sentence, or its display name. */
function titleOf({ step }: { step: BrowserStep }): string {
  return step.name ?? describeStep({ step });
}

/** `step` with its element target replaced (steps without a target are returned as they are). */
function withTarget({ step, target }: { step: BrowserStep; target: Target }): BrowserStep {
  return "target" in step ? ({ ...step, target } as BrowserStep) : step;
}

/**
 * The browser check editor, without the form plumbing: empty-state on-ramp for
 * a Chrome recording, the import review, one card per step (sentence, icon,
 * last-test badge, move, duplicate, delete), the per-type step panel, the test
 * drawer with screenshots and suggestions, and the element picker.
 */
export const BrowserStepsEditor: React.FC<BrowserStepsEditorProps> = ({
  steps: given,
  onEdit,
  secretEnv,
  secretNames,
  issues,
  itemId,
  test,
  unavailableReason,
  hostCompletion,
  title = "Browser check",
  device,
  limits,
  disabled,
}) => {
  const steps = given ?? EMPTY_STEPS;
  // A narrow card has no room for a drag handle: the Move buttons replace it.
  const compact = useIsMobile();
  const [openKey, setOpenKey] = React.useState<string>();
  const [typePickerOpen, setTypePickerOpen] = React.useState(false);
  const [imported, setImported] = React.useState<Imported>();
  const [importError, setImportError] = React.useState<string>();
  const [exportOpen, setExportOpen] = React.useState(false);
  const [importOpen, setImportOpen] = React.useState(false);
  const [drawerStepId, setDrawerStepId] = React.useState<string>();
  const [picker, setPicker] = React.useState<{
    /** The step being picked for: it may have moved by the time of a pick. */
    stepId: string;
    loading: boolean;
    error?: string;
    snapshot?: PageSnapshot;
    screenshot?: StepScreenshot;
  }>();

  const list = useStepList<BrowserStep>({
    steps,
    onStepsChange: (next) => onEdit({ steps: next }),
    keyPrefix: "browser-step",
    noun: "Step",
    cloneStep: ({ step }) => cloneStep({ step, steps }),
    getLabel: ({ step }) => titleOf({ step }),
  });

  const run = React.useMemo(
    () => parseBrowserRun({ envelope: test?.result, itemId, steps }),
    [test?.result, itemId, steps],
  );
  const entries = React.useMemo(() => traceById({ trace: run.trace }), [run.trace]);
  const values = React.useMemo(() => variableValues({ trace: run.trace }), [run.trace]);
  const problems = React.useMemo(
    () => (steps.length > 0 ? issuesByStep({ steps, issues, secretEnv }) : EMPTY_ISSUES),
    [steps, issues, secretEnv],
  );
  const hasRun = run.trace.length > 0;
  const passed = run.trace.filter((entry) => entry.status === "passed").length;

  // ---- test runs ------------------------------------------------------------
  const runAll = () => {
    void test?.run({ strategyConfigPatch: { screenshots: "all" } });
  };
  const runUpTo = (stepId: string) => {
    void test?.run({ configPatch: { upToStep: stepId }, strategyConfigPatch: { screenshots: "all" } });
  };

  // A test takes a while: only the latest request may still open the picker.
  const pickerRequest = React.useRef(0);
  const closePicker = () => {
    pickerRequest.current += 1;
    setPicker(undefined);
  };
  const startPicker = async (stepId: string) => {
    const index = steps.findIndex((step) => step.id === stepId);
    const previous = steps[index - 1];
    if (!previous || !test) return;
    pickerRequest.current += 1;
    const request = pickerRequest.current;
    setPicker({ stepId, loading: true });
    const envelope = await test.run({
      configPatch: { upToStep: previous.id, snapshot: true },
      strategyConfigPatch: { screenshots: "all" },
    });
    if (request !== pickerRequest.current) return;
    if (!envelope) {
      setPicker({ stepId, loading: false, error: "The test could not run. The Test panel says why." });
      return;
    }
    const parsed = parseBrowserRun({ envelope, itemId, steps });
    const pictures = parsed.screenshots.filter((candidate) => pictureOf({ screenshot: candidate }) !== undefined);
    const screenshot = screenshotOf({ screenshots: pictures, stepId: previous.id }) ?? pictures.at(-1);
    setPicker({
      stepId,
      loading: false,
      ...(parsed.snapshot ? { snapshot: parsed.snapshot } : {}),
      ...(screenshot ? { screenshot } : {}),
    });
  };

  // ---- editing ---------------------------------------------------------------
  const addStep = (type: BrowserStepType) => {
    const step = makeStep({ type, id: newStepId({ type, steps }) });
    setOpenKey(list.append(step));
  };

  const handleRecording = (text: string) => {
    const read = readRecording({ text });
    if (!read.ok) {
      setImportError(read.error);
      return;
    }
    setImportError(undefined);
    setImportOpen(false);
    setImported(read.result);
  };

  const applyImport = (applied: ImportApplied & { mode: ImportMode }) => {
    onEdit({ steps: applied.steps, secretEnv: applied.secretEnv });
    setImported(undefined);
    setOpenKey(undefined);
  };

  const startFromScratch = () => {
    const step = makeStep({ type: "goto", id: "open_page" });
    onEdit({ steps: [step] });
  };

  const bind = ({ stepId, binding }: { stepId: string; binding: SecretBinding }) => {
    const next = rebind({ steps, stepId, binding, secretEnv });
    onEdit({ steps: next.steps, secretEnv: next.secretEnv });
  };

  const applySuggestion = ({ index, locator }: { index: number; locator: Locator }) => {
    const step = steps[index];
    if (!step || !("target" in step) || !step.target) return;
    list.update({ index, step: withTarget({ step, target: replacePrimary({ target: step.target, locator }) }) });
  };

  const pickerIndex = picker ? steps.findIndex((step) => step.id === picker.stepId) : -1;
  const drawerIndex = drawerStepId === undefined ? -1 : steps.findIndex((step) => step.id === drawerStepId);
  const drawerStep = drawerIndex === -1 ? undefined : steps[drawerIndex];
  const exportPrepared = React.useMemo(
    () => (exportOpen ? prepareExport({ steps, title, device }) : undefined),
    [exportOpen, steps, title, device],
  );

  const importSheet = imported && (
    <ImportReviewSheet
      open
      onOpenChange={(open) => {
        if (!open) setImported(undefined);
      }}
      result={imported}
      existingSteps={steps}
      existingEnv={secretEnv}
      secretNames={secretNames}
      onApply={applyImport}
    />
  );

  const timeNotes = stepTimeNotes({
    steps: steps.map((step) => ({ name: titleOf({ step }), timeMs: step.timeoutMs })),
    defaultStepMs: limits?.step,
    totalMs: limits?.check,
  });

  if (steps.length === 0) {
    return (
      <div className="space-y-3">
        {unavailableReason && <UnavailableNotice reason={unavailableReason} />}
        <RecordingOnramp
          onRecording={handleRecording}
          onStartFromScratch={startFromScratch}
          {...(importError ? { error: importError } : {})}
          {...(disabled ? { disabled } : {})}
        />
        {importSheet}
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="browser-steps-editor">
      {unavailableReason && <UnavailableNotice reason={unavailableReason} />}
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={disabled} onClick={() => setTypePickerOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden />
          Add step
        </Button>
        {test && (
          <Button
            variant="secondary"
            disabled={disabled || !test.canRun || test.running || unavailableReason !== undefined}
            title={unavailableReason ?? test.disabledReason}
            onClick={runAll}
          >
            <FlaskConical className="mr-1.5 h-4 w-4" aria-hidden />
            {test.running ? "Testing..." : "Test steps"}
          </Button>
        )}
        <Button
          variant="ghost"
          disabled={disabled}
          onClick={() => {
            setImportError(undefined);
            setImportOpen(true);
          }}
        >
          <Upload className="mr-1.5 h-4 w-4" aria-hidden />
          Import recording
        </Button>
        <Button variant="ghost" onClick={() => setExportOpen(true)}>
          <FileDown className="mr-1.5 h-4 w-4" aria-hidden />
          Export as a Chrome recording
        </Button>
        {test?.error && !test.running && (
          <FormError className="w-full" data-testid="test-error">
            The test could not run: {test.error}
          </FormError>
        )}
        {hasRun && (
          <span className="text-xs text-muted-foreground" role="status" data-testid="test-summary">
            {passed} of {countLabel({ count: steps.length, singular: "step" })} passed in the last test
            {test?.stale ? " (out of date)" : ""}
          </span>
        )}
      </div>

      {timeNotes.length > 0 && (
        <ul className="space-y-1 text-xs text-warning" aria-label="Time limits" data-testid="step-time-notes">
          {timeNotes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}

      <StepList
        list={list}
        disabled={disabled}
        renderStep={({ step, index, stepKey, dragHandleProps, reorder, onDelete, onDuplicate }) => {
          const info = stepTypeInfo({ type: step.type });
          const entry = entries.get(step.id);
          const status = cardStatus({ entry, running: test?.running ?? false });
          const messages = problems.get(index);
          const availability = pickAvailability({ index, steps, test, unavailableReason });
          const pick: PickOnPage = {
            ...availability,
            onPick: () => void startPicker(step.id),
          };
          const expanded = openKey === stepKey;
          const showBadge = test !== undefined && (hasRun || test.running);
          return (
            <ActionCard
              id={stepKey}
              title={`${index + 1}. ${titleOf({ step })}`}
              summary={info.label}
              icon={info.icon as never}
              {...(compact ? {} : { dragHandleProps })}
              reorder={reorder}
              onDelete={disabled ? undefined : onDelete}
              expanded={expanded}
              onExpandedChange={(open) => setOpenKey(open ? stepKey : undefined)}
              errors={messages}
              trailing={
                showBadge ? (
                  <StepBadge
                    status={status}
                    {...(entry ? { durationMs: entry.durationMs } : {})}
                    {...(entry?.variables ? { variableCount: Object.keys(entry.variables).length } : {})}
                    {...(entry ? { onClick: () => setDrawerStepId(step.id) } : {})}
                  />
                ) : undefined
              }
              actions={[
                ...(test && !disabled
                  ? [{ label: "Run up to this step", icon: "Play" as const, onClick: () => runUpTo(step.id) }]
                  : []),
                ...(onDuplicate && !disabled ? [{ label: "Duplicate", icon: "Copy" as const, onClick: onDuplicate }] : []),
              ]}
            >
              {expanded && (
                <OpenStep
                  idPrefix={stepKey}
                  steps={steps}
                  index={index}
                  values={values}
                  secretEnv={secretEnv}
                  secretNames={secretNames}
                  hostCompletion={hostCompletion}
                  pick={pick}
                  disabled={disabled}
                  onChange={(next) => list.update({ index, step: next })}
                  onBind={(binding) => bind({ stepId: step.id, binding })}
                  checkEnvName={(binding) => envNameProblem({ steps, stepId: step.id, binding, secretEnv })}
                />
              )}
            </ActionCard>
          );
        }}
      />

      <StepTypePicker
        open={typePickerOpen}
        onOpenChange={setTypePickerOpen}
        title="Add step"
        description="Choose what the browser should do next."
        tabs={[
          {
            id: "steps",
            label: "Steps",
            searchFor: "steps",
            emptyText: "No step matches.",
            options: stepPickerOptions(),
          },
        ]}
        pickLabel="Add step"
        onPick={(option) => addStep(option.id as BrowserStepType)}
      />

      {drawerStep && (
        <StepResultDrawer
          open
          onOpenChange={(open) => {
            if (!open) setDrawerStepId(undefined);
          }}
          step={drawerStep}
          position={drawerIndex + 1}
          entry={entries.get(drawerStep.id)}
          screenshot={screenshotOf({ screenshots: run.screenshots, stepId: drawerStep.id })}
          beforeScreenshot={
            drawerIndex > 0
              ? pictureOf({
                  screenshot: screenshotOf({
                    screenshots: run.screenshots,
                    stepId: (steps[drawerIndex - 1] as BrowserStep).id,
                  }),
                })
              : undefined
          }
          stale={test?.stale ?? false}
          running={test?.running ?? false}
          canRun={(test?.canRun ?? false) && unavailableReason === undefined}
          disabled={disabled}
          canReplaceTarget={"target" in drawerStep && drawerStep.target !== undefined}
          onRunUpTo={() => runUpTo(drawerStep.id)}
          onUseSuggestion={(locator) => {
            const converted = toLocator({ suggestion: locator });
            if (converted) applySuggestion({ index: drawerIndex, locator: converted });
          }}
        />
      )}

      {picker && (
        <SnapshotPicker
          open
          onOpenChange={(open) => {
            if (!open) closePicker();
          }}
          afterLabel={
            pickerIndex > 0
              ? `after step ${pickerIndex}: ${stepLabel({ step: steps[pickerIndex - 1] as BrowserStep })}`
              : "before the first step"
          }
          loading={picker.loading}
          {...(picker.error ? { error: picker.error } : {})}
          snapshot={picker.snapshot}
          screenshot={picker.screenshot}
          onRetry={() => void startPicker(picker.stepId)}
          onPick={(target) => {
            const step = steps[pickerIndex];
            if (step) list.update({ index: pickerIndex, step: withTarget({ step, target }) });
          }}
        />
      )}

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent size="xl">
          <DialogHeader>
            <DialogTitle>Import a Chrome recording</DialogTitle>
            <DialogDescription>You can replace the current steps or add the recording after them.</DialogDescription>
          </DialogHeader>
          <RecordingOnramp onRecording={handleRecording} {...(importError ? { error: importError } : {})} />
        </DialogContent>
      </Dialog>

      {exportPrepared && <ExportDialog open onOpenChange={setExportOpen} prepared={exportPrepared} />}
      {importSheet}
    </div>
  );
};

/** The editor body of the open step, with completion for the steps before it. */
const OpenStep: React.FC<{
  idPrefix: string;
  steps: readonly BrowserStep[];
  index: number;
  values: Record<string, Record<string, string>>;
  secretEnv: Readonly<Record<string, string>>;
  secretNames: readonly string[];
  hostCompletion: FieldCompletionProvider | undefined;
  pick: PickOnPage;
  disabled?: boolean;
  onChange: (next: BrowserStep) => void;
  onBind: (binding: SecretBinding) => void;
  checkEnvName: (binding: SecretBinding) => string | undefined;
}> = ({ idPrefix, steps, index, values, secretEnv, secretNames, hostCompletion, pick, disabled, onChange, onBind, checkEnvName }) => {
  const step = steps[index] as BrowserStep;
  const completion = React.useMemo(
    () =>
      createFlowCompletionProvider({
        ...(hostCompletion ? { host: hostCompletion } : {}),
        read: () => ({
          groups: variableGroupsBefore({ steps, index, titleOf: (candidate) => titleOf({ step: candidate }) }),
          values,
          envNames: Object.keys(secretEnv),
        }),
      }),
    [steps, index, values, secretEnv, hostCompletion],
  );
  return (
    <StepPanelBody
      idPrefix={`${idPrefix}-panel`}
      step={step}
      secretEnv={secretEnv}
      secretNames={secretNames}
      completion={completion}
      pick={pick}
      disabled={disabled}
      onChange={onChange}
      onBind={onBind}
      checkEnvName={checkEnvName}
    />
  );
};
