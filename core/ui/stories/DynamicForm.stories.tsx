import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import {
  DynamicForm,
  KeyValueEditor,
  type JsonSchema,
  type KeyValuePair,
  type OptionsResolver,
} from "../src/components/DynamicForm";
import { VisibilityToggle } from "../src/components/DynamicForm/SecretFields";

const meta: Meta = {
  title: "Components/Forms/DynamicForm",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

const schema: JsonSchema = {
  type: "object",
  required: ["url", "method"],
  properties: {
    url: { type: "string", title: "URL", format: "uri", description: "Endpoint to probe" },
    method: {
      type: "string",
      title: "Method",
      enum: ["GET", "POST", "HEAD"],
      default: "GET",
    },
    timeoutMs: {
      type: "number",
      title: "Timeout (ms)",
      default: 5000,
      minimum: 100,
      maximum: 60_000,
    },
    followRedirects: {
      type: "boolean",
      title: "Follow redirects",
      default: true,
    },
    apiKey: {
      type: "string",
      title: "API key",
      "x-secret": true,
    },
  },
};

const Demo = () => {
  const [value, setValue] = useState<Record<string, unknown>>({});
  const [valid, setValid] = useState(false);
  return (
    <div className="max-w-xl space-y-4">
      <DynamicForm
        onDefaultsFilled={setValue}
        schema={schema}
        value={value}
        onValueChange={setValue}
        onValidChange={setValid}
      />
      <p className="text-xs text-muted-foreground">
        Valid: <strong>{String(valid)}</strong>
      </p>
      <pre className="text-xs bg-muted/50 rounded p-3 overflow-auto">
        {JSON.stringify(value, undefined, 2)}
      </pre>
    </div>
  );
};

export const FromSchema: Story = { render: () => <Demo /> };

const KvDemo = () => {
  const [pairs, setPairs] = useState<KeyValuePair[]>([
    { key: "Authorization", value: "Bearer ***" },
    { key: "X-Trace-Id", value: "abc-123" },
  ]);
  return (
    <div className="max-w-xl">
      <KeyValueEditor id="headers" value={pairs} onValueChange={setPairs} />
    </div>
  );
};

export const KeyValue: Story = { render: () => <KvDemo /> };

// Custom labels and a repeated key: the later row is flagged inline, because a
// record cannot hold a key twice (only the last value would be saved).
const KvDuplicateDemo = () => {
  const [pairs, setPairs] = useState<KeyValuePair[]>([
    { key: "region", value: "eu-west-1" },
    { key: "region", value: "us-east-1" },
  ]);
  return (
    <div className="max-w-xl">
      <KeyValueEditor
        id="custom-fields"
        value={pairs}
        onValueChange={setPairs}
        keyLabel="Field key"
        valueLabel="Field value"
        keyPlaceholder="key"
        valuePlaceholder="value"
        addLabel="Add field"
        emptyText="No custom fields yet."
      />
    </div>
  );
};

export const KeyValueDuplicateKey: Story = { render: () => <KvDuplicateDemo /> };

// Array-of-objects where each row's dropdowns are dynamic AND a row's `value`
// options depend on the row's OWN `key` plus the top-level `metricName`. This
// exercises the row-scoped formValues merge: the `value` resolver reads both
// `formValues.metricName` (whole-form) and `formValues.key` (its own row).
//
// This story is a visual demo only - it makes no assertions. The row-scoping
// behaviour it shows (each row's `value` resolver is invoked with THAT row's
// own `key`, and an `x-depends-on` key change re-fetches only the edited row)
// is guarded by the rendering/interaction test
// `../src/components/DynamicForm/rowScopedOptions.test.tsx`.
const arrayOfDynamicObjectsSchema: JsonSchema = {
  type: "object",
  required: ["metricName"],
  properties: {
    metricName: {
      type: "string",
      title: "Metric",
      "x-options-resolver": "metricName",
      "x-searchable": true,
    },
    labelFilters: {
      type: "array",
      title: "Label filters",
      description: "Each row's value options depend on that row's key.",
      items: {
        type: "object",
        properties: {
          key: {
            type: "string",
            title: "Key",
            "x-options-resolver": "labelKey",
            "x-depends-on": ["metricName"],
          },
          value: {
            type: "string",
            title: "Value",
            "x-options-resolver": "labelValue",
            "x-depends-on": ["metricName", "key"],
          },
        },
      },
    },
  },
};

const arrayOfDynamicObjectsResolvers: Record<string, OptionsResolver> = {
  metricName: async () => [
    { value: "http_requests_total", label: "http_requests_total" },
    { value: "http_request_duration_seconds", label: "http_request_duration_seconds" },
  ],
  labelKey: async (formValues) => {
    const metric = String(formValues.metricName ?? "");
    if (!metric) return [];
    return [
      { value: "method", label: "method" },
      { value: "code", label: "code" },
    ];
  },
  // Reads its OWN ROW's `key` (row-scoped) plus the whole-form `metricName`.
  labelValue: async (formValues) => {
    const key = String(formValues.key ?? "");
    if (!key) return [];
    return [
      { value: `${key}=a`, label: `${key}=a` },
      { value: `${key}=b`, label: `${key}=b` },
    ];
  },
};

const ArrayOfDynamicObjectsDemo = () => {
  const [value, setValue] = useState<Record<string, unknown>>({});
  return (
    <div className="max-w-xl space-y-4">
      <DynamicForm
        onDefaultsFilled={setValue}
        schema={arrayOfDynamicObjectsSchema}
        value={value}
        onValueChange={setValue}
        optionsResolvers={arrayOfDynamicObjectsResolvers}
      />
      <pre className="text-xs bg-muted/50 rounded p-3 overflow-auto">
        {JSON.stringify(value, undefined, 2)}
      </pre>
    </div>
  );
};

export const ArrayOfDynamicObjects: Story = {
  render: () => <ArrayOfDynamicObjectsDemo />,
};

const secretAndRowsSchema: JsonSchema = {
  type: "object",
  required: ["password", "enabled"],
  properties: {
    password: {
      type: "string",
      title: "Password",
      description: "The password your provider gave you.",
      "x-secret": true,
    },
    enabled: {
      type: "boolean",
      title: "Sign in before calling",
      description: "Turn on if your provider requires registration.",
    },
    namespaces: {
      type: "array",
      title: "Namespaces",
      items: {
        type: "object",
        properties: { name: { type: "string", title: "Name" } },
      },
    },
  },
};

const SecretAndRowsDemo = () => {
  const [value, setValue] = useState<Record<string, unknown>>({
    enabled: true,
    namespaces: [{ name: "payments" }],
  });
  return (
    <div className="max-w-xl">
      <DynamicForm
        onDefaultsFilled={setValue}
        schema={secretAndRowsSchema}
        value={value}
        onValueChange={setValue}
        keepExistingSecretFields={["password"]}
      />
    </div>
  );
};

/**
 * A stored secret (the eye is centered in the input, the placeholder does not
 * repeat the helper line), a required switch (star next to its label) and an
 * array whose rows carry their own Remove button inside the card.
 */
export const SecretSwitchAndRows: Story = {
  render: () => <SecretAndRowsDemo />,
};

const ToggleDemo = ({ multiline }: { multiline?: boolean }) => {
  const [visible, setVisible] = useState(false);
  return (
    <div
      className={`relative w-72 rounded-md border border-input bg-background ${multiline ? "h-24" : "h-10"}`}
    >
      <VisibilityToggle
        visible={visible}
        onToggle={() => setVisible((v) => !v)}
        multiline={multiline}
      />
    </div>
  );
};

/** The show/hide eye: vertically centered in a single-line input. */
export const VisibilityToggleSingleLine: Story = {
  render: () => <ToggleDemo />,
};

/** In a textarea the eye sits at the top right instead. */
export const VisibilityToggleMultiline: Story = {
  render: () => <ToggleDemo multiline />,
};

const missingSchema: JsonSchema = {
  type: "object",
  required: ["url", "region", "hosts"],
  properties: {
    url: { type: "string", title: "URL", format: "uri", description: "The address to check." },
    region: { type: "string", title: "Region", enum: ["eu", "us"] },
    hosts: { type: "array", title: "Hosts", items: { type: "string" }, minItems: 1 },
    note: { type: "string", title: "Note" },
  },
};

/** After a failed save (`revealAllErrors`) every empty field says what it needs. */
export const AfterFailedSave: Story = {
  render: () => {
    const Missing = () => {
      const [value, setValue] = useState<Record<string, unknown>>({});
      return (
        <div className="max-w-xl">
          <DynamicForm
            schema={missingSchema}
            value={value}
            onValueChange={setValue}
            onDefaultsFilled={setValue}
            revealAllErrors
          />
        </div>
      );
    };
    return <Missing />;
  },
};

/** Lists that hold nothing yet say so in one line. */
export const EmptyLists: Story = {
  render: () => (
    <div className="max-w-xl">
      <DynamicForm
        schema={{
          type: "object",
          properties: {
            headers: {
              type: "object",
              title: "Headers",
              additionalProperties: { type: "string" },
              "x-key-value": {},
            },
            hosts: { type: "array", title: "Hosts", items: { type: "string" } },
          },
        }}
        value={{}}
        onValueChange={() => {}}
        onDefaultsFilled={() => {}}
      />
    </div>
  ),
};
