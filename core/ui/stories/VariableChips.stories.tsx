import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react";
import { VariableChips } from "../src/components/VariableChips";

const meta: Meta<typeof VariableChips> = {
  title: "Components/Forms/VariableChips",
  component: VariableChips,
  tags: ["autodocs"],
};
export default meta;
type Story = StoryObj<typeof VariableChips>;

const variables = [
  { name: "system.name", description: "Name of the affected system" },
  { name: "problem.title", description: "Title of the problem" },
  { name: "since", description: "How long ago the problem started" },
];

function Demo() {
  const [text, setText] = useState("Alert: ");
  return (
    <div className="space-y-2">
      <VariableChips
        variables={variables}
        onInsert={(name) => setText((t) => `${t}{{${name}}} `)}
      />
      <p className="rounded border border-border bg-card p-2 font-mono text-sm">
        {text}
      </p>
    </div>
  );
}

export const InsertsIntoText: Story = { render: () => <Demo /> };

export const Disabled: Story = {
  args: { variables, onInsert: () => {}, disabled: true },
};
