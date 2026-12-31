import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  AutomationApi,
  type ProviderAction,
  type StepTestResult,
} from "@checkstack/automation-common";
import {
  Button,
  CancelButton,
  Label,
  ResultViewer,
  StepTestDrawer,
  Textarea,
  FormError,
} from "@checkstack/ui";
import { useAutomationRegistry, useExampleScope } from "./registry-context";
import {
  initialStepTestContextText,
  parseStepTestContext,
  stepTestEnvelope,
} from "./step-test.logic";

/**
 * Test ONE step with fake upstream data. Preview shows the exact inputs;
 * dry run (only for actions that declare one) simulates it; running for real
 * needs a second, explicit confirmation that shows what will be sent.
 */
export const StepTestPanel: React.FC<{
  action: ProviderAction;
  supportsDryRun: boolean;
}> = ({ action, supportsDryRun }) => {
  const client = usePluginClient(AutomationApi);
  const { automationId } = useAutomationRegistry();
  // Seeded from the editor's shared example data (latest run, a picked run or
  // the schema example); an edit is kept only while that choice stays.
  const { scope: exampleScope, seedKey } = useExampleScope();
  const [edited, setEdited] = React.useState<
    { key: string; text: string } | undefined
  >();
  const [result, setResult] = React.useState<StepTestResult | undefined>();
  const [confirming, setConfirming] = React.useState(false);

  const mutation = client.testStep.useGatedMutation({
    gateInput: automationId ? { automationId } : undefined,
    toast: { fail: "Could not test the step" },
    onSuccess: (data) => setResult(data),
  });

  if (!automationId) {
    return (
      <p className="text-xs text-muted-foreground">
        Save the automation to test this step: the test runs as its service
        account.
      </p>
    );
  }

  // Testing a step needs the right to change the automation.
  if (!mutation.allowed) return null;

  const text =
    edited?.key === seedKey
      ? edited.text
      : initialStepTestContextText({ exampleScope, event: "" });
  const parsed = parseStepTestContext({ text });

  const run = ({ mode, confirm }: { mode: "preview" | "dryRun" | "execute"; confirm: boolean }) => {
    if (!parsed.ok) return;
    mutation.mutate({
      automationId,
      action: { action: action.action, config: action.config },
      context: parsed.context,
      mode,
      confirm,
    });
  };

  const actions = (
    <>
      <Button
        size="sm"
        variant="secondary"
        disabled={!parsed.ok || mutation.isPending}
        onClick={() => {
          setConfirming(false);
          run({ mode: "preview", confirm: false });
        }}
      >
        Preview inputs
      </Button>
      <Button
        size="sm"
        variant="secondary"
        disabled={!parsed.ok || mutation.isPending || !supportsDryRun}
        title={supportsDryRun ? undefined : "This action cannot simulate itself"}
        onClick={() => {
          setConfirming(false);
          run({ mode: "dryRun", confirm: false });
        }}
      >
        Dry run
      </Button>
      <Button
        size="sm"
        variant="secondary"
        disabled={!parsed.ok || mutation.isPending}
        onClick={() => {
          // Show exactly what would be sent before offering the real run.
          setConfirming(true);
          run({ mode: "execute", confirm: false });
        }}
      >
        Run for real...
      </Button>
    </>
  );

  return (
    <StepTestDrawer
      title="Test this step"
      testId="step-test"
      inputs={
        <>
          <Label htmlFor="step-test-context" className="text-xs text-muted-foreground">
            Fake data the step sees (the event data and earlier steps' results)
          </Label>
          <Textarea
            id="step-test-context"
            value={text}
            onChange={(event) => setEdited({ key: seedKey, text: event.target.value })}
            className="min-h-28 font-mono text-xs"
            spellCheck={false}
          />
          {!parsed.ok && <FormError className="text-xs">{parsed.error}</FormError>}
        </>
      }
      actions={actions}
      result={
        result && (
          <>
            <ResultViewer result={stepTestEnvelope({ result })} density="compact" />
            {confirming && result.needsConfirmation && (
            <div className="mt-2 flex items-center gap-2">
              <Button
                size="sm"
                variant="destructive"
                disabled={mutation.isPending}
                onClick={() => {
                  run({ mode: "execute", confirm: true });
                  setConfirming(false);
                }}
              >
                Yes, run it for real
              </Button>
              <CancelButton size="sm" onClick={() => setConfirming(false)} />
            </div>
            )}
          </>
        )
      }
    />
  );
};
