import type { Meta, StoryObj } from "@storybook/react";
import React from "react";
import { z } from "zod";
import { defineForm, field } from "@checkstack/common";
import { DynamicForm } from "../src/components/DynamicForm/DynamicForm";
import type { JsonSchema } from "../src/components/DynamicForm/types";
import {
  demoStepsKind,
  demoUnrenderedKind,
  registerDemoStepsRenderer,
  type DemoStep,
} from "./support/demoSteps";

const meta: Meta = {
  title: "Components/Forms/DynamicForm/Step list field kind",
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "A config field declares a plugin field kind with `field.custom(kind)`; DynamicForm renders it through `FieldRendererSlot`. Here the fake `demo.steps` kind has a small step editor registered; `demo.unrendered-steps` has none, so DynamicForm shows the JSON/YAML text editor with validation. Server (zod) issues reach the right step card by path.",
      },
    },
  },
};

export default meta;
type Story = StoryObj;

const steps: DemoStep[] = [
  { id: "login", name: "Log in", url: "https://example.com/login", extract: "token" },
  { id: "profile", name: "Get profile", url: "https://example.com/me" },
];

const schemaFor = (kind: typeof demoStepsKind): JsonSchema =>
  defineForm(
    z.object({
      steps: field.custom(kind, {
        label: "Steps",
        description: "Ordered steps. Type ${{ steps. in a URL to reference an earlier step.",
      }),
    }),
  ).toJsonSchema() as JsonSchema;

const Demo: React.FC<{
  kind: typeof demoStepsKind;
  fieldErrors?: Record<string, string>;
}> = ({ kind, fieldErrors }) => {
  registerDemoStepsRenderer();
  const [value, setValue] = React.useState<Record<string, unknown>>({ steps });
  return (
    <div className="w-full max-w-[720px] space-y-4">
      <DynamicForm onDefaultsFilled={setValue} schema={schemaFor(kind)} value={value} onValueChange={setValue} fieldErrors={fieldErrors} />
      <details>
        <summary className="cursor-pointer text-xs text-muted-foreground">Saved value</summary>
        <pre className="mt-2 overflow-x-auto rounded border border-border bg-card p-2 text-xs">
          {JSON.stringify(value, undefined, 2)}
        </pre>
      </details>
    </div>
  );
};

export const WithRegisteredEditor: Story = { render: () => <Demo kind={demoStepsKind} /> };

export const IssuesOnTheRightStep: Story = {
  render: () => (
    <Demo
      kind={demoStepsKind}
      fieldErrors={{ "steps.1.url": "Enter a full URL", "steps.0.name": "Name is required" }}
    />
  ),
};

export const TextEditorFallback: Story = {
  render: () => (
    <Demo kind={demoUnrenderedKind} fieldErrors={{ "steps.1.url": "Enter a full URL" }} />
  ),
};
