import type { Meta, StoryObj } from "@storybook/react";
import type {
  KindDescription,
  ManifestValidationResult,
} from "@checkstack/gitops-common";
import { KindDetail } from "../src/components/KindDetail";
import { KindOverview } from "../src/components/KindOverview";
import {
  ValidateYamlPanel,
  ValidationResultView,
} from "../src/components/ValidateYamlPanel";
import { YamlBlock } from "../src/components/YamlBlock";

/**
 * The parts of the GitOps file reference (Settings > Developer tools). They render from plain data, so each can be checked here without
 * a backend.
 */
const meta: Meta = {
  title: "GitOps/File reference",
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj;

const specSchema = {
  type: "object",
  required: ["strategy", "intervalSeconds", "config"],
  properties: {
    strategy: {
      type: "string",
      minLength: 1,
      description: "Fully qualified strategy id, for example healthcheck-http.http.",
    },
    intervalSeconds: { type: "integer", minimum: 1, description: "Seconds between runs." },
    config: { type: "object", additionalProperties: {}, description: "Strategy configuration." },
    mode: { type: "string", enum: ["strict", "self-only"], default: "strict" },
    token: { type: "string", "x-secret": true, description: "Bearer token, as a secret reference." },
    collectors: {
      type: "array",
      items: {
        type: "object",
        required: ["collectorId"],
        properties: {
          collectorId: { type: "string" },
          assertions: {
            type: "array",
            items: {
              type: "object",
              required: ["field", "operator"],
              properties: { field: { type: "string" }, operator: { type: "string" } },
            },
          },
        },
      },
    },
  },
} as const;

const yaml = `apiVersion: checkstack.dev/v1
kind: Healthcheck
metadata:
  name: payments-http
spec:
  strategy: healthcheck-http.http
  intervalSeconds: 60
  config: {}
`;

const kind = {
  apiVersion: "checkstack.dev/v1",
  kind: "Healthcheck",
  plugin: { id: "healthcheck", title: "Health checks" },
  documented: true,
  docs: {
    summary: "A probe that runs on a schedule and decides whether something is up.",
    description:
      "A **Healthcheck** is a reusable check definition. It starts running once a system lists it.",
    whenToUse: "Declare one for every probe you want to run.",
    examples: [{ title: "HTTP check", description: "Probes a health endpoint.", yaml }],
    minimalExample: yaml,
    references: [
      { field: "spec.healthchecks[].ref", kind: "System", description: "Assigned from a System." },
    ],
    dependsOn: ["System"],
    secrets: "Use `${{ secrets.NAME }}` in fields marked secret.",
    onApply: { update: "Replaces the whole definition." },
    notes: ["A check no system lists never runs."],
  },
  metadataSchema: {
    type: "object",
    required: ["name"],
    properties: { name: { type: "string", description: "Identity of the object." } },
  },
  specSchema,
  mergedSpecSchema: specSchema,
  documentSchema: {
    type: "object",
    required: ["apiVersion", "kind", "metadata", "spec"],
    properties: {
      apiVersion: { const: "checkstack.dev/v1" },
      kind: { const: "Healthcheck" },
      metadata: {
        type: "object",
        required: ["name"],
        properties: { name: { type: "string", description: "Identity of the object." } },
      },
      spec: {
        ...specSchema,
        properties: {
          ...specSchema.properties,
          anomaly: { type: "object", properties: { enabled: { type: "boolean", default: true } } },
        },
      },
    },
  },
  schemaPath: "/api/gitops/v1/schemas/Healthcheck.json",
  extensions: [
    {
      namespace: "anomaly",
      plugin: { id: "anomaly", title: "Anomalies" },
      specSchema: { type: "object", properties: { enabled: { type: "boolean", default: true } } },
      docs: {
        summary: "Tune anomaly detection.",
        description: "Sets the defaults of the check.",
        example: "spec:\n  anomaly:\n    enabled: true\n",
      },
    },
  ],
  specSchemaDocumentation: [
    {
      fieldPath: "config",
      variantId: "healthcheck-http.http",
      label: "HTTP",
      specSchema: { type: "object", properties: { timeout: { type: "integer", default: 10_000 } } },
    },
  ],
} as unknown as KindDescription;

export const KindPage: Story = {
  render: () => (
    <div className="rounded-md border border-border bg-card p-5">
      <KindDetail kind={kind} tab="about" onTabChange={() => {}} hrefForKind={(name) => `?kind=${name}`} />
    </div>
  ),
};

export const KindExtensions: Story = {
  render: () => (
    <div className="rounded-md border border-border bg-card p-5">
      <KindDetail kind={kind} tab="extensions" onTabChange={() => {}} hrefForKind={(name) => `?kind=${name}`} />
    </div>
  ),
};

export const KindFields: Story = {
  render: () => (
    <div className="rounded-md border border-border bg-card p-5">
      <KindDetail kind={kind} tab="fields" onTabChange={() => {}} hrefForKind={(name) => `?kind=${name}`} />
    </div>
  ),
};

export const Overview: Story = { render: () => <KindOverview /> };

export const Example: Story = {
  render: () => <YamlBlock value={yaml} label="Healthcheck example" fileName="healthcheck.yaml" />,
};

const invalid: ManifestValidationResult = {
  valid: false,
  documents: [
    {
      index: 0,
      line: 1,
      apiVersion: "checkstack.dev/v1",
      kind: "SLO",
      name: "payments",
      valid: false,
      action: "none",
      references: [{ path: "spec.systemRef", apiVersion: "checkstack.dev/v1", kind: "System", name: "payments-api", resolution: "missing" }],
      secrets: [{ name: "TOKEN", exists: false }],
      issues: [
        {
          severity: "error",
          code: "spec-invalid",
          path: "spec.target",
          message: "Too big: expected number to be <=100",
          fix: "Use at most 100.",
          line: 9,
        },
        {
          severity: "warning",
          code: "unknown-field",
          path: "spec.windowDay",
          message: '"windowDay" is not a field of SLO; a sync ignores it.',
          fix: 'Did you mean "windowDays"?',
          line: 10,
        },
      ],
    },
  ],
  issues: [],
  applyOrder: [],
  summary: { documents: 1, create: 0, update: 0, unchanged: 0, invalid: 1, warnings: 1 },
};

const valid: ManifestValidationResult = {
  valid: true,
  documents: [
    {
      index: 0,
      line: 1,
      apiVersion: "checkstack.dev/v1",
      kind: "System",
      name: "payments-api",
      valid: true,
      action: "create",
      references: [],
      secrets: [],
      issues: [],
    },
  ],
  issues: [],
  applyOrder: [{ apiVersion: "checkstack.dev/v1", kind: "System", name: "payments-api" }],
  summary: { documents: 1, create: 1, update: 0, unchanged: 0, invalid: 0, warnings: 0 },
};

export const ValidationInvalid: Story = { render: () => <ValidationResultView result={invalid} /> };
export const ValidationValid: Story = { render: () => <ValidationResultView result={valid} /> };

export const ValidatePanel: Story = {
  render: () => (
    <ValidateYamlPanel
      onValidate={() => {}}
      pending={false}
      result={invalid}
      initialContent={yaml}
    />
  ),
};
