import type { Meta, StoryObj } from "@storybook/react";
import React from "react";
import { FormRow } from "../src/components/FormRow";
import { StructuredField } from "../src/components/DynamicForm/StructuredField";

const meta: Meta<typeof StructuredField> = {
  title: "Components/Editors/StructuredField",
  component: StructuredField,
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "The JSON/YAML text editor DynamicForm shows for a plugin field kind whose editor is not loaded. It only passes on text that parses and satisfies the field's JSON Schema, and lists problems with their position.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof StructuredField>;

const schema = {
  type: "array",
  items: {
    type: "object",
    required: ["id", "url"],
    properties: { id: { type: "string" }, url: { type: "string" } },
  },
} as const;

const Demo: React.FC<{ issues?: Array<{ path: Array<string | number>; message: string }> }> = ({
  issues,
}) => {
  const [value, setValue] = React.useState<unknown>([{ id: "login", url: "https://example.com" }]);
  return (
    <FormRow label="Steps" htmlFor="structured-demo" className="w-full max-w-[560px]">
      <StructuredField
        id="structured-demo"
        label="Steps"
        value={value}
        propSchema={schema as never}
        onChange={setValue}
        issues={issues}
      />
    </FormRow>
  );
};

export const Default: Story = { render: () => <Demo /> };
export const WithServerIssues: Story = {
  render: () => <Demo issues={[{ path: [0, "url"], message: "Enter a full URL" }]} />,
};
