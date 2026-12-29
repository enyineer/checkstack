import type { Meta, StoryObj } from "@storybook/react";
import React, { useState } from "react";
import type { AssertableFieldDto } from "@checkstack/common";
import { ResultValue } from "@checkstack/ui";
import {
  RuleEditor,
  type AssertionItemInput,
  type RuleEditorSample,
} from "../src/components/rules/RuleEditor";

/**
 * The visual rule editor of a health check item ("When is it healthy"):
 * rules and groups (All of / Any of / None of), worded operators, severity
 * only shown when Degraded, inline validation with the critic-3 timing, and
 * a live verdict per rule against the last test.
 */
const meta: Meta = {
  title: "Health checks/Rule editor",
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj;

const assertable: AssertableFieldDto[] = [
  { field: "statusCode", label: "Status code", symptom: "had an unexpected value", kind: "number" },
  { field: "responseTimeMs", label: "Response time", symptom: "had an unexpected value", kind: "duration", unit: "ms" },
  { field: "body", label: "Response body", symptom: "had an unexpected value", kind: "json" },
  { field: "contentType", label: "Content type", symptom: "had an unexpected value", kind: "string" },
];

const defaults: AssertionItemInput[] = [
  { id: "default-status", field: "statusCode", operator: "lessThan", value: 400, severity: "unhealthy" },
];

const withGroups: AssertionItemInput[] = [
  { id: "rule-1", field: "statusCode", operator: "equals", value: 200 },
  { id: "rule-2", field: "responseTimeMs", operator: "lessThan", value: 500, severity: "degraded" },
  {
    kind: "group",
    id: "group-1",
    mode: "any",
    label: "Service reports healthy",
    severity: "unhealthy",
    rules: [
      { id: "rule-3", field: "body", jsonPath: "$.status", operator: "equals", value: "ok" },
      { id: "rule-4", field: "body", jsonPath: "$.checks[*].up", match: "every", operator: "isTrue" },
    ],
  },
  { id: "rule-5", field: "body", jsonPath: "$.version", operator: "exists", optional: true },
];

const sampleValues = {
  statusCode: 503,
  responseTimeMs: 212,
  contentType: "application/json",
  body: JSON.stringify({ status: "degraded", checks: [{ name: "db", up: true }, { name: "cache", up: false }] }),
};

const Harness: React.FC<{
  initial: AssertionItemInput[];
  showAllIssues?: boolean;
  sample?: RuleEditorSample;
  readOnly?: boolean;
}> = ({ initial, showAllIssues = false, sample, readOnly }) => {
  const [value, setValue] = useState(initial);
  const [valid, setValid] = useState(true);
  return (
    <div className="max-w-4xl space-y-3">
      <RuleEditor
        assertable={assertable}
        value={value}
        onChange={setValue}
        showAllIssues={showAllIssues}
        onValidChange={setValid}
        sample={sample}
        readOnly={readOnly}
        defaults={defaults}
        idPrefix="story"
      />
      <p className="text-xs text-muted-foreground">{valid ? "Every rule is filled in." : "Some rules need attention."}</p>
      <ResultValue value={value} label="Stored rules" />
    </div>
  );
};

export const Empty: Story = {
  render: () => <Harness initial={[]} />,
};

export const WithGroups: Story = {
  render: () => <Harness initial={withGroups} />,
};

export const WithSamplePassAndFail: Story = {
  render: () => <Harness initial={withGroups} sample={{ values: sampleValues, stale: false }} />,
};

export const WithStaleSample: Story = {
  render: () => <Harness initial={withGroups} sample={{ values: sampleValues, stale: true }} />,
};

export const ReadOnly: Story = {
  render: () => <Harness initial={withGroups} sample={{ values: sampleValues, stale: false }} readOnly />,
};

export const IssuesShown: Story = {
  render: () => (
    <Harness
      initial={[
        { id: "rule-1", field: "statusCode", operator: "lessThan" },
        { id: "rule-2", field: "body", jsonPath: "status", operator: "matches", value: String.raw`(a)\1` },
        { id: "rule-3", field: "responseTimeMs", operator: "greaterThan", value: "fast" },
      ]}
      showAllIssues
    />
  ),
};
