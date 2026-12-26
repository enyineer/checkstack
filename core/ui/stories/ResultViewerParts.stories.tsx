import type { Meta, StoryObj } from "@storybook/react";
import type { ResultEnvelope } from "@checkstack/common";
import {
  DiffPanel,
  ItemErrorsPanel,
  RulesPanel,
  StageStepper,
  TimingPanel,
  VerdictHeader,
} from "../src/components/ResultViewer/Panels";
import {
  BodySectionView,
  HeadersTable,
  StreamView,
  ValueSectionView,
} from "../src/components/ResultViewer/SectionViews";
import { ResultTree } from "../src/components/ResultViewer/ResultTree";
import { PickableValue } from "../src/components/ResultViewer/PickPopover";
import { diffResultEnvelopes } from "../src/components/ResultViewer/diff.logic";
import { pressToOpen } from "./support/play";

/**
 * The building blocks `ResultViewer` composes, each on its own. Hosts use
 * `ResultViewer`; these stories make each part reviewable in isolation.
 */
const meta: Meta = {
  title: "Components/Data/ResultViewer/Parts",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

const result: ResultEnvelope = {
  verdict: "degraded",
  summary: "Region latency is above 500 ms",
  durationMs: 420,
  location: { label: "Satellite eu-1" },
  stage: {
    steps: [
      { id: "dns", label: "DNS", status: "ok", durationMs: 3 },
      { id: "connect", label: "Connect", status: "ok", durationMs: 20 },
      { id: "tls", label: "TLS", status: "skipped" },
      { id: "request", label: "Request", status: "ok" },
      { id: "response", label: "Response", status: "ok", durationMs: 397 },
    ],
  },
  timings: {
    phases: [
      { id: "dns", label: "DNS", ms: 3 },
      { id: "connect", label: "Connect", ms: 20 },
      { id: "ttfb", label: "Waiting", ms: 380, estimated: true },
      { id: "download", label: "Download", ms: 17 },
    ],
  },
  sections: [],
  rules: [
    {
      ruleId: "latency",
      field: "responseTimeMs",
      label: "Response time",
      operator: "lessThan",
      value: 500,
      state: "fail",
      actual: "812",
      actualType: "number",
      severity: "degraded",
    },
    { ruleId: "code", field: "statusCode", label: "Status code", operator: "equals", value: 200, state: "pass" },
  ],
  decidedBy: ["latency"],
};

export const Header: Story = {
  render: () => <VerdictHeader result={result} onRunAgain={() => {}} sticky={false} />,
};

export const Stages: Story = {
  render: () => <StageStepper stage={result.stage!} />,
};

export const Rules: Story = {
  render: () => <RulesPanel result={result} viewerId="parts" />,
};

export const Timing: Story = {
  render: () => (
    <div className="max-w-md">
      <TimingPanel timings={result.timings!} />
    </div>
  ),
};

export const ItemErrors: Story = {
  render: () => (
    <div className="max-w-md">
      <ItemErrorsPanel
        result={{ itemErrors: [{ itemId: "e1", itemLabel: "TypeScript script", message: "Disk almost full" }] }}
      />
    </div>
  ),
};

/** Several items failed for the same reason: one row, not five. */
export const ItemErrorsSameReason: Story = {
  render: () => (
    <div className="max-w-md">
      <ItemErrorsPanel
        result={{
          itemCount: 3,
          itemErrors: ["/health", "/login", "/cart"].map((path) => ({
            itemId: path,
            itemLabel: `GET https://shop.example.com${path}`,
            itemNoun: "requests",
            message: "connection refused",
          })),
        }}
      />
    </div>
  ),
};

export const Diff: Story = {
  render: () => (
    <DiffPanel
      compareLabel="the last healthy run"
      diff={diffResultEnvelopes({
        before: { ...result, verdict: "passed", rules: result.rules?.map((rule) => ({ ...rule, state: "pass" })) },
        after: result,
      })}
    />
  ),
};

const value = { ok: true, checks: [{ name: "db", ms: 12 }, { name: "cache", ms: 3 }] };

export const Tree: Story = {
  render: () => (
    <ResultTree value={value} sectionId="result" ariaLabel="Result" viewerId="parts" mode="inspect" />
  ),
};

/**
 * A pickable value: click opens the "add rule" popover with the suggested
 * sentence; Shift+click adds the rule directly.
 */
export const PickableValuePopover: Story = {
  render: () => (
    <p className="font-mono text-sm">
      statusCode:{" "}
      <PickableValue
        pick={{ sectionId: "result", path: "$.statusCode", value: 503, label: "Status code", suggestedOperator: "equals" }}
        onPick={() => {}}
        ariaLabel="Add rule for $.statusCode, value 503, number"
      >
        503
      </PickableValue>
    </p>
  ),
  play: pressToOpen({ name: /Add rule for/ }),
};

/** Pick mode in the tree: Enter on a value opens its popover, Shift+Enter adds directly. */
export const TreePickMode: Story = {
  render: () => (
    <ResultTree value={value} sectionId="result" ariaLabel="Result" viewerId="parts-pick" mode="pick" onPick={() => {}} />
  ),
};

export const Sections: Story = {
  render: () => (
    <div className="flex max-w-3xl flex-col gap-4">
      <BodySectionView
        section={{ kind: "body", id: "body", label: "Body", contentType: "text/plain", text: "plain text body", byteLength: 15 }}
        viewerId="parts"
        mode="inspect"
      />
      <ValueSectionView
        section={{ kind: "value", id: "value", label: "Value", value }}
        viewerId="parts"
        mode="inspect"
      />
      <HeadersTable
        section={{ kind: "headers", id: "headers", label: "Headers", entries: [["Content-Type", "text/plain"]] }}
        mode="inspect"
      />
      <StreamView section={{ kind: "stream", id: "log", label: "Log", stream: "log", text: "line 1\nline 2" }} />
    </div>
  ),
};
