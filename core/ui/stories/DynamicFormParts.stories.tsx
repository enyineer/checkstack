import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { ArrayItemRow } from "../src/components/DynamicForm/ArrayItemRow";
import { FieldFallbackNotice } from "../src/components/DynamicForm/ContributedField";
import { DynamicOptionsField } from "../src/components/DynamicForm/DynamicOptionsField";
import { FormBody } from "../src/components/DynamicForm/FormBody";
import { FormField } from "../src/components/DynamicForm/FormField";
import { JsonField } from "../src/components/DynamicForm/JsonField";
import { MultiTypeEditorField } from "../src/components/DynamicForm/MultiTypeEditorField";
import { PickOrTemplateField } from "../src/components/DynamicForm/PickOrTemplateField";
import {
  SecretField,
  SecretRecordField,
  SecretTextareaField,
} from "../src/components/DynamicForm/SecretFields";
import { TimeZoneField } from "../src/components/DynamicForm/TimeZoneField";
import type {
  JsonSchema,
  JsonSchemaProperty,
  OptionsResolver,
} from "../src/components/DynamicForm/types";
import { FormRow } from "../src/components/FormRow";
import { Input } from "../src/components/Input";
import { createReferenceCompletionProvider } from "../src/components/TemplateValueInput";

/**
 * The parts `DynamicForm` and `SchemaForm` are built from, each rendered on its
 * own. Pages use the whole forms; these stories show what one part draws.
 */
const meta: Meta = {
  title: "Components/Forms/DynamicForm parts",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

const systemResolvers: Record<string, OptionsResolver> = {
  systems: async () => [
    { value: "sys-api", label: "Payments API" },
    { value: "sys-db", label: "Orders database" },
    { value: "sys-edge", label: "Edge proxy" },
  ],
};

const FormFieldDemo = () => {
  const [value, setValue] = useState<unknown>("https://api.example.com/health");
  const propSchema: JsonSchemaProperty = {
    type: "string",
    title: "URL",
    format: "uri",
    description: "Endpoint to probe",
  };
  return (
    <div className="max-w-md">
      <FormField
        id="field-url"
        path="url"
        fieldKey="url"
        label="URL"
        propSchema={propSchema}
        value={value}
        isRequired
        formValues={{ url: value }}
        onChange={setValue}
      />
    </div>
  );
};

/** One field, rendered from its JSON schema property. */
export const SingleFormField: Story = { render: () => <FormFieldDemo /> };

const FormBodyDemo = () => {
  const schema: JsonSchema = {
    type: "object",
    required: ["host"],
    properties: {
      host: { type: "string", title: "Host" },
      port: { type: "number", title: "Port", default: 5432 },
      ssl: { type: "boolean", title: "Use TLS", default: true },
    },
  };
  const [value, setValue] = useState<Record<string, unknown>>({
    host: "db.internal",
    port: 5432,
    ssl: true,
  });
  return (
    <div className="max-w-md">
      <FormBody
        schema={schema}
        value={value}
        onFieldChange={({ key, value: next }) =>
          setValue((current) => ({ ...current, [key]: next }))
        }
        shared={{}}
      />
    </div>
  );
};

/** The field layout shared by `DynamicForm` and `SchemaForm`. */
export const Body: Story = { render: () => <FormBodyDemo /> };

const JsonFieldDemo = () => {
  const [value, setValue] = useState<Record<string, unknown>>({
    "Content-Type": "application/json",
  });
  return (
    <div className="max-w-xl">
      <JsonField
        id="field-headers"
        label="Headers"
        value={value}
        propSchema={{
          type: "object",
          additionalProperties: { type: "string" },
        }}
        onChange={setValue}
      />
    </div>
  );
};

/** A JSON object edited as text and validated against its schema. */
export const Json: Story = { render: () => <JsonFieldDemo /> };

const DynamicOptionsDemo = () => {
  const [value, setValue] = useState<unknown>("sys-api");
  return (
    <div className="max-w-md">
      <FormRow label="System" htmlFor="field-system" hint="The system the check belongs to." required>
      <DynamicOptionsField
        id="field-system"
        label="System"
        value={value}
        resolverName="systems"
        formValues={{ system: value }}
        optionsResolvers={systemResolvers}
        onChange={setValue}
      />
      </FormRow>
    </div>
  );
};

/** A picker whose options a resolver loads at run time. */
export const DynamicOptions: Story = { render: () => <DynamicOptionsDemo /> };

const PickOrTemplateDemo = () => {
  const [value, setValue] = useState<unknown>("{{ trigger.payload.systemId }}");
  return (
    <div className="max-w-md">
      <PickOrTemplateField
        id="field-target"
        row={{ label: "Target system", required: true, optional: false }}
        label="Target system"
        value={value}
        resolverName="systems"
        formValues={{ target: value }}
        optionsResolvers={systemResolvers}
        templateCompletionProvider={createReferenceCompletionProvider([
          { path: "trigger.payload.systemId", type: "string", description: "The system of the event" },
        ])}
        onChange={setValue}
      />
    </div>
  );
};

/** A picker that can also hold a `{{ }}` template (automation configs). */
export const PickOrTemplate: Story = { render: () => <PickOrTemplateDemo /> };

const MultiTypeDemo = () => {
  const [value, setValue] = useState<string | null>('{\n  "status": "ok"\n}');
  return (
    <div className="max-w-xl">
      <MultiTypeEditorField
        id="field-body"
        row={{
          label: "Request body",
          required: false,
          optional: true,
          hint: "Sent with POST and PUT requests.",
        }}
        value={value}
        editorTypes={["none", "raw", "json", "yaml"]}
        onValueChange={setValue}
      />
    </div>
  );
};

/** A body field that switches between input modes. */
export const MultiTypeEditor: Story = { render: () => <MultiTypeDemo /> };

/** The note under a field whose contributed renderer failed or is missing. */
export const FallbackNotice: Story = {
  render: () => (
    <div className="max-w-md space-y-1">
      <Input defaultValue="sys-api" aria-label="System id" />
      <FieldFallbackNotice>
        The system picker could not load, so this field takes a system id.
      </FieldFallbackNotice>
    </div>
  ),
};

const SecretFieldsDemo = () => {
  const [token, setToken] = useState("");
  const [key, setKey] = useState("");
  const [headers, setHeaders] = useState<Record<string, unknown>>({ Authorization: "" });
  return (
    <div className="max-w-md space-y-6">
      <SecretField
        id="part-token"
        row={{ label: "API token", required: true }}
        value={token}
        storedSecret
        onChange={(next) => setToken(typeof next === "string" ? next : "")}
      />
      <SecretTextareaField
        id="part-key"
        row={{ label: "Private key", hint: "The whole file, with its first and last line." }}
        value={key}
        onChange={(next) => setKey(typeof next === "string" ? next : "")}
      />
      <SecretRecordField
        id="part-headers"
        row={{ label: "Secret headers", optional: true }}
        path="headers"
        value={headers}
        onChange={(next) =>
          setHeaders(typeof next === "object" && next !== null ? { ...next } : {})
        }
      />
    </div>
  );
};

/** One secret line, a secret of several lines, and named secrets. */
export const SecretFields: Story = { render: () => <SecretFieldsDemo /> };

const ArrayItemRowDemo = () => {
  const [hosts, setHosts] = useState(["api.example.com", ""]);
  return (
    <div className="max-w-md space-y-3">
      {hosts.map((host, index) => (
        <ArrayItemRow
          key={index}
          item={host}
          label={`Host ${index + 1}`}
          isObject={false}
          onRemove={() => setHosts(hosts.filter((_, at) => at !== index))}
        >
          <FormRow label={`Host ${index + 1}`} htmlFor={`host-${index}`}>
            <Input
              id={`host-${index}`}
              value={host}
              onChange={(event) =>
                setHosts(hosts.map((old, at) => (at === index ? event.target.value : old)))
              }
            />
          </FormRow>
        </ArrayItemRow>
      ))}
    </div>
  );
};

/** One entry of a list. A filled entry asks before it goes, an empty one does not. */
export const ListEntry: Story = { render: () => <ArrayItemRowDemo /> };

const TimeZoneFieldDemo = ({ isRequired }: { isRequired: boolean }) => {
  const [zone, setZone] = useState<string | undefined>("Europe/Berlin");
  const id = isRequired ? "zone-required" : "zone-optional";
  return (
    <FormRow label="Time zone" htmlFor={id} required={isRequired}>
      <TimeZoneField
        id={id}
        value={zone}
        isRequired={isRequired}
        invalid={false}
        errorId={undefined}
        onChange={setZone}
      />
    </FormRow>
  );
};

/** An IANA time zone from the list; one that is not required offers "Not set". */
export const TimeZones: Story = {
  render: () => (
    <div className="max-w-md space-y-4">
      <TimeZoneFieldDemo isRequired={false} />
      <TimeZoneFieldDemo isRequired />
    </div>
  ),
};
