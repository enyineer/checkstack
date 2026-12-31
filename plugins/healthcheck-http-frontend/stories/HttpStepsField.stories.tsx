import type { Meta, StoryObj } from "@storybook/react";
import {
  FieldHarness,
  failedTrace,
  flow,
  passedTrace,
  testState,
} from "./support/fixtures";

/**
 * The step editor of an HTTP flow check: cards with `GET /path`, the name and
 * the badge of the last test; a panel (a bottom sheet on a phone) with the
 * Request, Extract and Assertions tabs; the variables of the flow; and the
 * secrets it uses. In the health check editor the Assertions tab shows the
 * same rule rows the check's own rules use; here a stand-in stands for them.
 */
const meta: Meta = {
  title: "Health checks/HTTP flow steps",
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj;

export const Empty: Story = {
  render: () => <FieldHarness initial={{ steps: [], secretEnv: undefined }} test={testState()} />,
};

export const ThreeSteps: Story = {
  render: () => <FieldHarness initial={{ steps: flow }} test={testState()} />,
};

export const WithErrors: Story = {
  render: () => (
    <FieldHarness
      test={testState()}
      issues={[
        { path: [0, "url"], message: "Enter a full URL" },
        { path: [1, "extract", 0, "variable"], message: "Use letters, digits and underscores" },
        { path: [2, "headers", 0, "name"], message: '"Bad Name" is not a valid header name.' },
      ]}
    />
  ),
};

export const TestPassed: Story = {
  render: () => (
    <FieldHarness
      test={testState({
        values: { trace: passedTrace, stepsPassed: 3, stepsTotal: 3, success: true },
        testedAt: Date.now(),
      })}
    />
  ),
};

export const TestFailed: Story = {
  render: () => (
    <FieldHarness
      test={testState({
        values: {
          trace: failedTrace,
          failedStep: "who_am_i",
          failureReason: "statusCode equals 200 failed (it was 401)",
          stepsPassed: 1,
          stepsTotal: 3,
        },
        testedAt: Date.now(),
      })}
    />
  ),
};

export const TestRunning: Story = {
  render: () => <FieldHarness test={testState({ running: true })} />,
};

export const TestOutOfDate: Story = {
  render: () => (
    <FieldHarness
      test={testState({
        stale: true,
        values: { trace: passedTrace, stepsPassed: 3, stepsTotal: 3 },
      })}
    />
  ),
};

export const TestNotAvailable: Story = {
  render: () => (
    <FieldHarness test={testState({ canRun: false, disabledReason: "Fix the settings above first." })} />
  ),
};

export const ReadOnly: Story = {
  render: () => <FieldHarness disabled test={testState()} />,
};

export const WithoutHealthCheckEditor: Story = {
  name: "Outside the health check editor",
  render: () => <FieldHarness noHost />,
};
