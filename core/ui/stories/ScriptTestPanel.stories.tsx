import type { Meta, StoryObj } from "@storybook/react";
import React from "react";
import type { ResultEnvelope } from "@checkstack/common";
import {
  ScriptTestPanel,
  ContextSampleEditor,
  type ScriptTestPanelResult,
} from "../src/components/ScriptTestPanel";
import type { ResultPick } from "../src/components/ResultViewer";

const meta: Meta<typeof ScriptTestPanel> = {
  title: "Components/Editors/ScriptTestPanel",
  component: ScriptTestPanel,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof ScriptTestPanel>;

function delay<T>(value: T, ms = 400): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), ms));
}

const successResult: ScriptTestPanelResult = {
  result: { id: "INC-42", ok: true },
  stdout: "Resolved incident INC-42\nDone.",
  stderr: "",
  durationMs: 128,
  timedOut: false,
};

const shellSuccessResult: ScriptTestPanelResult = {
  stdout: "INC-42",
  stderr: "",
  exitCode: 0,
  durationMs: 42,
  timedOut: false,
};

const failureResult: ScriptTestPanelResult = {
  stdout: "",
  stderr: "TypeError: Cannot read properties of undefined (reading 'id')",
  durationMs: 31,
  timedOut: false,
  error: "Cannot read properties of undefined (reading 'id')",
};

export const CollapsedByDefault: Story = {
  render: () => (
    <div className="max-w-xl">
      <ScriptTestPanel onRun={() => delay(successResult)} />
    </div>
  ),
};

export const TypeScriptSuccess: Story = {
  render: () => (
    <div className="max-w-xl">
      <ScriptTestPanel onRun={() => delay(successResult)} defaultOpen />
    </div>
  ),
};

export const ShellSuccess: Story = {
  render: () => (
    <div className="max-w-xl">
      <ScriptTestPanel onRun={() => delay(shellSuccessResult)} defaultOpen />
    </div>
  ),
};

export const Failure: Story = {
  render: () => (
    <div className="max-w-xl">
      <ScriptTestPanel onRun={() => delay(failureResult)} defaultOpen />
    </div>
  ),
};

export const WithSampleContextEditor: Story = {
  render: () => {
    const Wrapper: React.FC = () => {
      const [context, setContext] = React.useState(
        '{\n  "trigger": {\n    "event": "incident.created",\n    "payload": { "id": "INC-42" }\n  }\n}',
      );
      return (
        <div className="max-w-xl">
          <ScriptTestPanel
            onRun={() => delay(successResult)}
            defaultOpen
            contextEditor={
              <ContextSampleEditor value={context} onChange={setContext} />
            }
          />
        </div>
      );
    };
    return <Wrapper />;
  },
};

export const Disabled: Story = {
  render: () => (
    <div className="max-w-xl">
      <ScriptTestPanel onRun={() => delay(successResult)} defaultOpen disabled />
    </div>
  ),
};

// ─── Host-supplied result semantics (health-check script collectors) ───────
//
// A host maps the run to its own envelope. The health-check shell collector
// treats a non-zero exit as a COMPLETED run whose exit code the rules grade,
// and only a crash or timeout as a failed run. This story inlines a small
// version of that mapping (the real one lives in healthcheck-frontend's
// `script-test.logic.ts`) and makes the result fields pickable.

function collectorEnvelope(run: ScriptTestPanelResult): ResultEnvelope {
  const completed = !run.timedOut && run.error === undefined;
  const sections: ResultEnvelope["sections"] = [
    {
      kind: "value",
      id: "result",
      label: "Result",
      value: {
        exitCode: run.exitCode,
        success: completed && run.exitCode === 0,
        executionTimeMs: run.durationMs,
        timedOut: run.timedOut,
      },
    },
  ];
  if (run.stdout) {
    sections.push({ kind: "stream", id: "stdout", label: "stdout", stream: "stdout", text: run.stdout });
  }
  if (run.stderr) {
    sections.push({ kind: "stream", id: "stderr", label: "stderr", stream: "stderr", text: run.stderr });
  }
  return {
    verdict: completed ? "passed" : "transportFailure",
    summary: run.timedOut
      ? `Timed out after ${run.durationMs} ms, so the run fails before any rule is checked`
      : completed
        ? `Exited with code ${run.exitCode}, a result your rules grade`
        : `The script could not complete: ${run.error}`,
    durationMs: run.durationMs,
    sections,
    assertable: [
      { field: "exitCode", label: "Exit code", symptom: "had an unexpected value", kind: "number", sectionId: "result" },
      { field: "success", label: "Success", symptom: "had an unexpected value", kind: "boolean", sectionId: "result" },
    ],
  };
}

const SHELL_NOTE =
  "A non-zero exit code is a result your rules grade (by default the exit code must be 0). A script that cannot start or times out fails the run before any rule is checked.";

const exitThreeResult: ScriptTestPanelResult = {
  stdout: "disk usage 91%",
  stderr: "warning: /var is almost full",
  exitCode: 3,
  durationMs: 64,
  timedOut: false,
};

const timedOutResult: ScriptTestPanelResult = {
  stdout: "waiting for lock...",
  stderr: "",
  exitCode: -1,
  durationMs: 30_000,
  timedOut: true,
  error: "Script execution timed out",
};

/** A non-zero exit is a completed run: the exit code is picked into a rule. */
export const ShellExitCodeIsAResult: Story = {
  render: () => {
    const Wrapper: React.FC = () => {
      const [picked, setPicked] = React.useState<ResultPick | null>(null);
      return (
        <div className="max-w-xl space-y-2">
          <ScriptTestPanel
            onRun={() => delay(exitThreeResult)}
            defaultOpen
            toEnvelope={collectorEnvelope}
            outcomeNote={SHELL_NOTE}
            onPick={setPicked}
          />
          <p className="text-xs text-muted-foreground">
            {picked
              ? `Picked ${picked.path} = ${JSON.stringify(picked.value)}`
              : "Run, then click a value in Result to pick it."}
          </p>
        </div>
      );
    };
    return <Wrapper />;
  },
};

/** A timeout is the transport failure that fails the run before rules. */
export const ShellTimedOut: Story = {
  render: () => (
    <div className="max-w-xl">
      <ScriptTestPanel
        onRun={() => delay(timedOutResult)}
        defaultOpen
        toEnvelope={collectorEnvelope}
        outcomeNote={SHELL_NOTE}
      />
    </div>
  ),
};

/** Declared secrets get optional test overrides (never the real secret). */
export const WithSecretOverrides: Story = {
  render: () => (
    <div className="max-w-xl">
      <ScriptTestPanel
        onRun={() => delay(shellSuccessResult)}
        defaultOpen
        secretEnv={{ API_TOKEN: "${{ secrets.api_token }}" }}
      />
    </div>
  ),
};
