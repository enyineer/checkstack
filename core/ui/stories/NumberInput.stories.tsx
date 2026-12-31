import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { NumberInput } from "../src/components/NumberInput";
import { FormRow } from "../src/components/FormRow";

const meta: Meta<typeof NumberInput> = {
  title: "Components/Inputs/NumberInput",
  component: NumberInput,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof NumberInput>;

const Demo = ({
  initial,
  optional,
  unit,
}: {
  initial?: number;
  optional?: boolean;
  unit?: string;
}) => {
  const [value, setValue] = useState<number | null>(initial ?? null);
  return (
    <div className="max-w-sm space-y-2">
      <FormRow
        label="Max lines"
        htmlFor="story-number"
        hint={`Committed value: ${value ?? "not set"}`}
      >
        <NumberInput
          id="story-number"
          value={value}
          onValueChange={setValue}
          optional={optional}
          min={1}
          max={1000}
          integer
          unit={unit}
        />
      </FormRow>
    </div>
  );
};

/** Typing is free; blur or Enter rounds and clamps to 1 to 1000. */
export const Basic: Story = { render: () => <Demo initial={100} /> };

/** With a unit suffix. */
export const WithUnit: Story = { render: () => <Demo initial={512} unit="MB" /> };

/** An empty optional field clears the value. */
export const Optional: Story = { render: () => <Demo optional /> };

export const Invalid: Story = {
  render: () => (
    <div className="max-w-sm">
      <FormRow label="Threshold" htmlFor="story-invalid" error="Enter 1 or more.">
        <NumberInput id="story-invalid" value={0} onValueChange={() => {}} invalid />
      </FormRow>
    </div>
  ),
};
