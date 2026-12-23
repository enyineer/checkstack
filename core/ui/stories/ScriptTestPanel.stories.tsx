import type { Meta, StoryObj } from "@storybook/react";
import React from "react";
import {
  ScriptTestPanel,
  ContextSampleEditor,
  type ScriptTestPanelResult,
} from "../src/components/ScriptTestPanel";
import { press } from "./support/play";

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
  play: press({ name: "Run", shows: /Script ran in/ }),
};

export const ShellSuccess: Story = {
  render: () => (
    <div className="max-w-xl">
      <ScriptTestPanel onRun={() => delay(shellSuccessResult)} defaultOpen />
    </div>
  ),
  play: press({ name: "Run", shows: /Script ran in/ }),
};

export const Failure: Story = {
  render: () => (
    <div className="max-w-xl">
      <ScriptTestPanel onRun={() => delay(failureResult)} defaultOpen />
    </div>
  ),
  play: press({ name: "Run", shows: /Cannot read properties/ }),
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
              <ContextSampleEditor value={context} onValueChange={setContext} />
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

/** The server says so, too: `error` carries the exit code of a shell script. */
const exitThreeResult: ScriptTestPanelResult = {
  stdout: "disk usage 91%",
  stderr: "warning: /var is almost full",
  exitCode: 3,
  durationMs: 64,
  timedOut: false,
  error: "Shell script exited with code 3",
};

const timedOutResult: ScriptTestPanelResult = {
  stdout: "waiting for lock...",
  stderr: "",
  exitCode: -1,
  durationMs: 30_000,
  timedOut: true,
  error: "Script execution timed out",
};

/** An exit code other than 0 fails the run, here and in the automation. */
export const ShellExitCodeFailed: Story = {
  render: () => (
    <div className="max-w-xl">
      <ScriptTestPanel onRun={() => delay(exitThreeResult)} defaultOpen />
    </div>
  ),
  play: press({ name: "Run", shows: /exited with code 3/ }),
};

/** The script took too long and was stopped. */
export const ShellTimeoutFailed: Story = {
  render: () => (
    <div className="max-w-xl">
      <ScriptTestPanel onRun={() => delay(timedOutResult)} defaultOpen />
    </div>
  ),
  play: press({ name: "Run", shows: /timed out after/ }),
};

/** While the script runs, the button waits. */
export const Running: Story = {
  render: () => (
    <div className="max-w-xl">
      <ScriptTestPanel onRun={() => new Promise<ScriptTestPanelResult>(() => {})} defaultOpen />
    </div>
  ),
  play: press({ name: "Run", shows: /Running/ }),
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
