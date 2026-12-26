import React from "react";
import type { Meta, StoryObj } from "@storybook/react";
import { ConnectionTestPanel } from "../src/components/ConnectorSetup/ConnectionTestPanel";
import {
  SchemaFormSections,
  useSchemaFormSections,
} from "../src/components/ConnectorSetup/SchemaFormSections";
import { useEditorSections } from "../src/components/EditorPage/EditorPage";
import {
  ConnectorSetupLayout,
  useConnectorSetup,
} from "../src/components/ConnectorSetup/ConnectorSetupLayout";
import {
  ConnectorTypePicker,
  type ConnectorTypeOption,
} from "../src/components/ConnectorSetup/ConnectorTypePicker";
import type { ConnectionTestResult } from "../src/components/ConnectorSetup/connection-test.logic";
import type { JsonSchema } from "../src/components/DynamicForm/types";
import { applySchemaDefaults } from "../src/components/DynamicForm/utils";
import { press } from "./support/play";

const meta: Meta = {
  title: "Components/Layout/ConnectorSetup",
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "The pieces of a connector setup page (notification channel, sign-in method, secrets backend): `ConnectorTypePicker` (choose a type), `SchemaFormSections` (the type's config schema as one editor section per declared `x-sections` entry), `ConnectionTestPanel` (the Test step) and `ConnectorSetupLayout` (the standard order on the editor kit). They sit on `EditorBody` / `EditorSection` / `EditorSaveBar`.",
      },
    },
  },
};

export default meta;
type Story = StoryObj;

const TYPES: ConnectorTypeOption[] = [
  { id: "slack", label: "Slack", description: "Post alerts to a channel through a bot.", icon: "MessageSquare", badge: "Configured" },
  { id: "email", label: "Email", description: "Send alerts over SMTP.", icon: "Mail" },
  { id: "webhook", label: "Webhook", description: "POST a JSON payload to any URL.", icon: "Webhook" },
  { id: "teams", label: "Microsoft Teams", description: "Not available on this plan.", icon: "Users", disabled: true },
];

function PickerDemo() {
  const [value, setValue] = React.useState<string | null>("email");
  return (
    <div className="max-w-3xl bg-background p-6">
      <ConnectorTypePicker options={TYPES} value={value} onValueChange={setValue} ariaLabel="Channel type" />
    </div>
  );
}

/** Choose a type when creating. */
export const PickerCreate: Story = {
  render: () => <PickerDemo />,
};

/** The type is fixed when editing: a compact row, "Change" only when offered. */
export const PickerFixed: Story = {
  render: () => (
    <div className="max-w-3xl space-y-3 bg-background p-6">
      <ConnectorTypePicker options={TYPES} value="slack" fixed />
      <ConnectorTypePicker options={TYPES} value="slack" fixed onChangeClick={() => {}} />
    </div>
  ),
};

function result(partial: ConnectionTestResult): () => Promise<ConnectionTestResult> {
  return () => new Promise((resolve) => setTimeout(() => resolve(partial), 900));
}

/** Idle, with a hint (and disabled with a reason). */
export const TestIdle: Story = {
  render: () => (
    <div className="max-w-2xl space-y-6 bg-background p-6">
      <ConnectionTestPanel onTest={result({ ok: true, message: "ok" })} />
      <ConnectionTestPanel
        onTest={result({ ok: true, message: "ok" })}
        disabled
        disabledReason="Fill in the bot token first."
      />
    </div>
  ),
};

/** Press Run test: it runs for about a second. */
export const TestRunning: Story = {
  render: () => (
    <div className="max-w-2xl bg-background p-6">
      <ConnectionTestPanel onTest={() => new Promise<ConnectionTestResult>(() => {})} />
    </div>
  ),
  play: press({ name: "Run test", shows: /Testing|Running/ }),
};

/** Press Run test: a green result with the duration. */
export const TestSuccess: Story = {
  render: () => (
    <div className="max-w-2xl bg-background p-6">
      <ConnectionTestPanel onTest={result({ ok: true, message: "Authenticated as checkstack-bot.", durationMs: 842 })} />
    </div>
  ),
  play: press({ name: "Run test", shows: /Authenticated as checkstack-bot/ }),
};

/** Press Run test: a red result with collapsible details. */
export const TestFailure: Story = {
  render: () => (
    <div className="max-w-2xl bg-background p-6">
      <ConnectionTestPanel
        onTest={result({
          ok: false,
          message: "Slack rejected the token.",
          details: "POST https://slack.com/api/auth.test\n200 { ok: false, error: \"invalid_auth\" }",
          durationMs: 1320,
        })}
      />
    </div>
  ),
  play: press({ name: "Run test", shows: /Slack rejected the token/ }),
};

const SLACK_SCHEMA = {
  type: "object",
  "x-sections": [
    { id: "workspace", title: "Workspace", description: "Where alerts are posted." },
    { id: "access", title: "Access" },
    { id: "delivery", title: "Delivery" },
  ],
  properties: {
    workspaceName: { type: "string", title: "Workspace name", minLength: 1, "x-section": "workspace" },
    channel: { type: "string", title: "Default channel", default: "#alerts", "x-section": "workspace" },
    botToken: { type: "string", title: "Bot token", "x-secret": true, minLength: 1, "x-section": "access" },
    signingSecret: { type: "string", title: "Signing secret", "x-secret": true, "x-section": "access", "x-advanced": true },
    mention: { type: "boolean", title: "Mention @here on critical alerts", default: true, "x-section": "delivery" },
    retryEvery: { type: "number", title: "Retry every", default: 300, minimum: 60, "x-duration": true, "x-section": "delivery" },
  },
  required: ["workspaceName", "botToken"],
} as unknown as JsonSchema;

/** Before a type is chosen there is nothing to fill in. */
const NO_SETTINGS: JsonSchema = { type: "object", properties: {} };

function DemoSetup({ mode }: { mode: "create" | "edit" }) {
  const [typeId, setTypeId] = React.useState<string | undefined>(mode === "edit" ? "slack" : undefined);
  const [value, setValue] = React.useState<Record<string, unknown>>(() =>
    applySchemaDefaults({
      schema: SLACK_SCHEMA,
      value: mode === "edit" ? { workspaceName: "Acme", channel: "#ops" } : {},
    }).value,
  );
  const [enabled, setEnabled] = React.useState(true);
  const [saved, setSaved] = React.useState(false);
  const keptSecrets = mode === "edit" ? ["botToken"] : [];
  const setup = useConnectorSetup({
    prefix: "demo",
    mode,
    schema: typeId ? SLACK_SCHEMA : undefined,
    value,
    keptSecrets,
    idPrefix: "demo-field",
    typeId,
    hasTest: true,
    hasStatus: true,
  });
  return (
    <div className="bg-background p-6">
      <ConnectorSetupLayout
        title={mode === "create" ? "Add notification channel" : "Slack"}
        subtitle="Send alerts to a Slack workspace."
        setup={setup}
        type={{
          options: TYPES,
          value: typeId ?? null,
          onValueChange: setTypeId,
          description: "Each type has its own settings below.",
        }}
        form={{
          schema: typeId ? SLACK_SCHEMA : NO_SETTINGS,
          value,
          onValueChange: setValue,
          onDefaultsFilled: setValue,
          idPrefix: "demo-field",
          keptSecrets,
        }}
        test={{
          onTest: result({ ok: true, message: "Authenticated as checkstack-bot.", durationMs: 640 }),
          resetKey: JSON.stringify(value),
          disabled: setup.issues.length > 0,
          disabledReason: "Fix the settings above before testing.",
        }}
        status={{
          enabled,
          label: "Use this channel",
          onEnabledChange: setEnabled,
          description: "A channel that is off keeps its settings but receives no alerts.",
        }}
        saveBar={{
          dirty: true,
          pending: false,
          createLabel: "Create team channel",
          summary: [saved ? "Saved." : typeId ? "Adds a Slack channel." : "Choose a type first."],
          onSave: () => setSaved(true),
          onCancel: () => setSaved(false),
        }}
      />
    </div>
  );
}

/** A full setup page: Type, three schema sections, Test, Status. */
export const SetupPageCreate: Story = { render: () => <DemoSetup mode="create" /> };

/** Editing: no Type section, the stored token is kept. */
export const SetupPageEdit: Story = { render: () => <DemoSetup mode="edit" /> };

function DemoSchemaSections() {
  const [value, setValue] = React.useState<Record<string, unknown>>(
    () => applySchemaDefaults({ schema: SLACK_SCHEMA, value: {} }).value,
  );
  const { sectionDefs, issues } = useSchemaFormSections({
    schema: SLACK_SCHEMA,
    value,
    idPrefix: "demo-sections",
  });
  const editor = useEditorSections({ prefix: "demo-sections", sections: sectionDefs, issues });
  return (
    <div className="space-y-4 bg-background p-6">
      <SchemaFormSections
        onDefaultsFilled={setValue}
        schema={SLACK_SCHEMA}
        value={value}
        onValueChange={setValue}
        idPrefix="demo-sections"
        sectionProps={editor.sectionProps}
      />
    </div>
  );
}

/** A config schema split into one editor section per `x-sections` entry. */
export const SchemaSections: Story = { render: () => <DemoSchemaSections /> };
