import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { TemplateInput } from "../src/components/TemplateInput";

const meta: Meta<typeof TemplateInput> = {
  title: "Components/Automation/TemplateInput",
  component: TemplateInput,
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "High-level template editor. The default text mode is a single-line input with autocomplete after typing two opening braces; the code modes delegate to the shared code editor.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof TemplateInput>;

const properties = [
  { path: "trigger.payload.title", type: "string" },
  { path: "trigger.payload.severity", type: "string" },
  { path: "var.region", type: "string" },
];

const TextDemo = () => {
  const [value, setValue] = useState("Incident: {{ trigger.payload.title }}");
  return (
    <div className="w-96">
      <TemplateInput
        id="template-input-text"
        value={value}
        onChange={setValue}
        templateProperties={properties}
        placeholder="Message"
      />
    </div>
  );
};

export const Text: Story = { render: () => <TextDemo /> };
