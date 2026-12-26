import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import {
  CaptionWithDelimiters,
  EXPRESSION_HINT,
  TemplateValueInput,
} from "../src/components/TemplateValueInput";
import type { TemplateProperty } from "../src/components/CodeEditor";

const meta: Meta<typeof TemplateValueInput> = {
  title: "Components/Automation/TemplateValueInput",
  component: TemplateValueInput,
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "Single-line input with `{{` template autocomplete. Type `{{` to open the picker.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof TemplateValueInput>;

const sampleProperties: TemplateProperty[] = [
  { path: "trigger.event", type: "string", description: "Event id." },
  { path: "trigger.payload.incidentId", type: "string" },
  { path: "trigger.payload.title", type: "string" },
  { path: "trigger.payload.severity", type: '"low" | "high"' },
  { path: "var.outer", type: "string" },
  { path: "artifact.jira.issue.key", type: "string" },
];

const WithPropertiesDemo = () => {
  const [value, setValue] = useState("Title: ");
  return (
    <div className="w-full max-w-96 p-4">
      <TemplateValueInput
        value={value}
        onValueChange={setValue}
        placeholder="Type {{ to insert a variable…"
        templateProperties={sampleProperties}
      />
    </div>
  );
};

const NoPropertiesDemo = () => {
  const [value, setValue] = useState("");
  return (
    <div className="w-full max-w-96 p-4">
      <TemplateValueInput
        value={value}
        onValueChange={setValue}
        placeholder="No template autocomplete here"
      />
    </div>
  );
};

const ExpressionModeDemo = () => {
  const [value, setValue] = useState(
    "artifacts.find.issue_search.found != true",
  );
  return (
    <div className="w-full max-w-96 space-y-4 p-4">
      <TemplateValueInput
        value={value}
        onValueChange={setValue}
        mode="expression"
        placeholder="trigger.payload.severity == &quot;high&quot;"
      />
      <p className="text-muted-foreground text-xs">
        Focus the field for the expression hint. Type a <code>{"{{"}</code> to
        see the inline error - expressions reference fields directly, with no
        template delimiters.
      </p>
    </div>
  );
};

export const WithProperties: Story = {
  render: () => <WithPropertiesDemo />,
};

export const NoProperties: Story = {
  render: () => <NoPropertiesDemo />,
};

/**
 * Expression mode: a focus hint plus an inline error when the value wrongly
 * contains `{{ }}` template delimiters (e.g. a condition / trigger filter).
 */
export const ExpressionMode: Story = {
  render: () => <ExpressionModeDemo />,
};

/**
 * The caption helper keeps the `{{ }}` pair as one unbreakable chunk, so a
 * narrow column never wraps between the two braces.
 */
export const CaptionKeepsDelimitersTogether: Story = {
  render: () => (
    <p className="w-40 text-xs text-muted-foreground">
      <CaptionWithDelimiters text={EXPRESSION_HINT} />{" "}
      <CaptionWithDelimiters text="Wrap a field in {{ }} to insert its value." />
    </p>
  ),
};
