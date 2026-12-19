import type { Meta, StoryObj } from "@storybook/react";
import React from "react";
import type { CollectorTestState } from "@checkstack/healthcheck-common";
import { importChromeRecording, type BrowserStep } from "@checkstack/healthcheck-browser-common";
import { BrowserStepsEditor } from "../src/components/BrowserStepsEditor";
import { ImportReviewSheet } from "../src/components/ImportReviewSheet";
import { RecordingOnramp } from "../src/components/RecordingOnramp";
import { SnapshotPicker } from "../src/components/SnapshotPicker";
import { StepPanelBody } from "../src/components/StepPanelBody";
import { StepResultDrawer } from "../src/components/StepResultDrawer";
import { parseBrowserRun } from "../src/logic/browser-run.logic";
import { LOGIN_RECORDING_TEXT, SAMPLE_STEPS, failingEnvelope, snapshotEnvelope } from "../src/logic/fixtures";
import { createTemplateCompletionProvider } from "@checkstack/ui";

/**
 * The browser check editor. There is no live browser: users record a flow in
 * their own Chrome (DevTools Recorder), drop the exported JSON here, review it,
 * and edit every step as a card. A test shows a screenshot per step, and the
 * picker turns a click on a test screenshot into a locator.
 */
const meta: Meta = {
  title: "Health checks/Browser steps editor",
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj;

const ITEM = "item-1";
const SECRET_NAMES = ["login_password", "api_key"];

/** Holds the steps and secretEnv like the form does. */
const Host: React.FC<{
  initial: BrowserStep[];
  secretEnv?: Record<string, string>;
  test?: Partial<CollectorTestState>;
  unavailableReason?: string;
}> = ({ initial, secretEnv: initialEnv = {}, test, unavailableReason }) => {
  const [steps, setSteps] = React.useState(initial);
  const [secretEnv, setSecretEnv] = React.useState(initialEnv);
  const fullTest: CollectorTestState | undefined = test
    ? { result: undefined, stale: false, running: false, canRun: true, run: async () => snapshotEnvelope({ itemId: ITEM }), ...test }
    : undefined;
  return (
    <div className="max-w-3xl">
      <BrowserStepsEditor
        steps={steps}
        secretEnv={secretEnv}
        secretNames={SECRET_NAMES}
        issues={[]}
        itemId={ITEM}
        title="Sign in to the app"
        {...(fullTest ? { test: fullTest } : {})}
        {...(unavailableReason ? { unavailableReason } : {})}
        onEdit={(next) => {
          setSteps(next.steps);
          if (next.secretEnv) setSecretEnv(next.secretEnv);
        }}
      />
    </div>
  );
};

/** First thing a new browser check shows: how to bring a Chrome recording in. */
export const EmptyState: Story = {
  render: () => <Host initial={[]} test={{}} />,
};

/** Drop zone with an import that failed. */
export const EmptyStateWithError: Story = {
  render: () => (
    <div className="max-w-3xl">
      <RecordingOnramp
        onRecording={() => {}}
        onStartFromScratch={() => {}}
        error="This does not look like a Chrome Recorder export (expected an object with a steps array)"
      />
    </div>
  ),
};

const imported = (() => {
  const result = importChromeRecording({ input: LOGIN_RECORDING_TEXT });
  if (!result.ok) throw new Error(result.error);
  return result;
})();

/** Review after paste or drop: steps as sentences, a required secret, suggested checks. */
export const ImportReviewWithSecretBinding: Story = {
  render: () => (
    <ImportReviewSheet
      open
      onOpenChange={() => {}}
      result={imported}
      existingSteps={[]}
      existingEnv={{}}
      secretNames={SECRET_NAMES}
      onApply={() => {}}
    />
  ),
};

/** A flow with secrets bound, ready to test. Open a card to edit it. */
export const FilledFlow: Story = {
  render: () => <Host initial={SAMPLE_STEPS} secretEnv={{ PASSWORD: "${{ secrets.login_password }}" }} test={{}} />,
};

/** Last test: step 4 failed to find its button, step 5 was skipped. Click a badge for the screenshot. */
export const TestResultsOnCards: Story = {
  render: () => (
    <Host
      initial={SAMPLE_STEPS}
      secretEnv={{ PASSWORD: "${{ secrets.login_password }}" }}
      test={{ result: failingEnvelope({ itemId: ITEM }) }}
    />
  ),
};

const failingRun = parseBrowserRun({ envelope: failingEnvelope({ itemId: ITEM }), itemId: ITEM, steps: SAMPLE_STEPS });

/** The drawer of the failing step: outlined element, match count, failure class, suggested targets. */
export const FailingStepWithSuggestions: Story = {
  render: () => (
    <StepResultDrawer
      open
      onOpenChange={() => {}}
      step={SAMPLE_STEPS[3] as BrowserStep}
      position={4}
      entry={failingRun.trace[3]}
      screenshot={failingRun.screenshots[0]}
      viewport={{ width: 1280, height: 720 }}
      stale={false}
      running={false}
      canRun
      canReplaceTarget
      onRunUpTo={() => {}}
      onUseSuggestion={() => {}}
    />
  ),
};

const snapshotRun = parseBrowserRun({ envelope: snapshotEnvelope({ itemId: ITEM }), itemId: ITEM, steps: SAMPLE_STEPS });

/** Click an element on the test screenshot, or choose it from the searchable list. */
export const ElementPicker: Story = {
  render: () => (
    <SnapshotPicker
      open
      onOpenChange={() => {}}
      afterLabel="after step 3: Type a secret value into field labeled 'Password'"
      loading={false}
      snapshot={snapshotRun.snapshot}
      screenshot={snapshotRun.screenshots[0]}
      onRetry={() => {}}
      onPick={() => {}}
    />
  ),
};

/** The picker while the earlier steps run. */
export const ElementPickerLoading: Story = {
  render: () => (
    <SnapshotPicker
      open
      onOpenChange={() => {}}
      afterLabel="after step 1"
      loading
      snapshot={undefined}
      screenshot={undefined}
      onRetry={() => {}}
      onPick={() => {}}
    />
  ),
};

const completion = createTemplateCompletionProvider({ fields: [], filters: [], mode: "template" });

const PanelHarness: React.FC<{ initial: BrowserStep }> = ({ initial }) => {
  const [step, setStep] = React.useState(initial);
  return (
    <div className="max-w-2xl rounded-lg border border-border bg-card p-4">
      <StepPanelBody
        idPrefix="story"
        step={step}
        onChange={setStep}
        onBind={() => {}}
        secretEnv={{ PASSWORD: "${{ secrets.login_password }}" }}
        secretNames={SECRET_NAMES}
        completion={completion}
        pick={{ available: true, onPick: () => {} }}
      />
    </div>
  );
};

/** A click step's panel: Find by, role and name, narrowing, and the ordered fallback chain. */
export const ElementTargetWithFallbacks: Story = {
  render: () => (
    <PanelHarness
      initial={{
        id: "sign_in",
        type: "click",
        target: {
          role: "button",
          name: "Sign in",
          exact: true,
          fallbacks: [{ text: "Sign in" }, { css: "#login-form > button" }],
        },
      }}
    />
  ),
};

/** A check step: form view, or one line of Playwright expect that stays in sync. */
export const CheckStepFormAndPlaywright: Story = {
  render: () => (
    <PanelHarness
      initial={{
        id: "check_welcome",
        type: "check",
        target: { role: "heading", name: "Welcome back" },
        matcher: "toBeVisible",
      }}
    />
  ),
};

/** A script step: the code editor with page, expect, vars and secrets typed. */
export const ScriptStep: Story = {
  render: () => (
    <PanelHarness
      initial={{
        id: "count_notifications",
        type: "script",
        code: "const count = await page.locator('.notification').count();\nreturn count;\n",
      }}
    />
  ),
};

/** A password field bound to a secret. */
export const SensitiveFillStep: Story = {
  render: () => <PanelHarness initial={SAMPLE_STEPS[2] as BrowserStep} />,
};

/** This server has no browser: the notice explains the image and satellite requirement. */
export const BrowserUnavailable: Story = {
  render: () => (
    <Host
      initial={SAMPLE_STEPS}
      secretEnv={{ PASSWORD: "${{ secrets.login_password }}" }}
      test={{}}
      unavailableReason="Browser unavailable: this node runs the standard Checkstack image, which ships no browser."
    />
  ),
};
