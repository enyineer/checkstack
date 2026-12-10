import React from "react";
import { FlaskConical } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  AutomationApi,
  type ProviderAction,
  type StepTestResult,
} from "@checkstack/automation-common";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Label,
  Textarea,
} from "@checkstack/ui";
import { useAutomationRegistry, useExampleScope } from "./registry-context";
import {
  describeStepTestResult,
  initialStepTestContextText,
  parseStepTestContext,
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

  const mutation = client.testStep.useMutation({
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

  const outcome = result ? describeStepTestResult({ result }) : undefined;
  return (
    <div className="space-y-2 rounded border border-border bg-surface p-3" data-testid="step-test-panel">
      <div className="flex items-center gap-1.5 text-xs font-medium">
        <FlaskConical className="h-3.5 w-3.5" aria-hidden />
        Test this step
      </div>
      <Label htmlFor="step-test-context" className="text-xs text-muted-foreground">
        Fake data the step sees (trigger payload and earlier step outputs)
      </Label>
      <Textarea
        id="step-test-context"
        value={text}
        onChange={(event) => setEdited({ key: seedKey, text: event.target.value })}
        className="min-h-28 font-mono text-xs"
        spellCheck={false}
      />
      {!parsed.ok && <p className="text-xs text-destructive">{parsed.error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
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
          variant="outline"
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
          variant="outline"
          disabled={!parsed.ok || mutation.isPending}
          onClick={() => {
            // Show exactly what would be sent before offering the real run.
            setConfirming(true);
            run({ mode: "execute", confirm: false });
          }}
        >
          Run for real...
        </Button>
      </div>
      {outcome && result && (
        <Alert variant={outcome.tone === "error" ? "error" : "info"}>
          <AlertTitle>{outcome.title}</AlertTitle>
          <AlertDescription className="space-y-2">
            {outcome.detail && <p>{outcome.detail}</p>}
            {result.dryRun && (
              <div className="space-y-1">
                <p className="font-medium">{result.dryRun.summary}</p>
                {result.dryRun.payload !== undefined && (
                  <pre className="max-h-64 overflow-auto rounded bg-surface-inset p-2 text-[11px]">
                    {JSON.stringify(result.dryRun.payload, null, 2)}
                  </pre>
                )}
              </div>
            )}
            {result.renderedConfig && (
              <pre className="max-h-48 overflow-auto rounded bg-surface-inset p-2 text-[11px]">
                {JSON.stringify(result.renderedConfig, null, 2)}
              </pre>
            )}
            {result.artifact !== undefined && (
              <div className="space-y-1">
                <p className="font-medium">
                  {result.artifactError
                    ? "Output the artifact type rejected (not recorded)"
                    : "Output"}
                </p>
                <pre
                  className="max-h-32 overflow-auto rounded bg-surface-inset p-2 text-[11px]"
                  data-testid="step-test-artifact"
                >
                  {JSON.stringify(result.artifact, null, 2)}
                </pre>
              </div>
            )}
          </AlertDescription>
        </Alert>
      )}
      {confirming && result?.needsConfirmation && (
        <div className="flex items-center gap-2">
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
          <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
};
