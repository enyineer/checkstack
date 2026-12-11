import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { FieldGroup, FormRow } from "../src/components/FormRow";
import { Input } from "../src/components/Input";
import { NumberInput } from "../src/components/NumberInput";
import { Toggle } from "../src/components/Toggle";

const meta: Meta<typeof FormRow> = {
  title: "Components/Inputs/FormRow",
  component: FormRow,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof FormRow>;

export const Basic: Story = {
  render: () => (
    <div className="max-w-sm">
      <FormRow label="Title" htmlFor="story-title" hint="Shown above the panel.">
        <Input id="story-title" defaultValue="Requests" />
      </FormRow>
    </div>
  ),
};

export const WithError: Story = {
  render: () => (
    <div className="max-w-sm">
      <FormRow label="Name" htmlFor="story-name" required error="Name is required.">
        <Input id="story-name" invalid />
      </FormRow>
    </div>
  ),
};

/** A switch sits on the label's line. */
export const Inline: Story = {
  render: () => {
    const Demo = () => {
      const [checked, setChecked] = useState(true);
      return (
        <div className="max-w-sm">
          <FormRow label="Show legend" inline size="sm">
            <Toggle checked={checked} onCheckedChange={setChecked} aria-label="Show legend" />
          </FormRow>
        </div>
      );
    };
    return <Demo />;
  },
};

/** Groups of dense rows, as in the dashboard panel options column. */
export const Groups: Story = {
  render: () => {
    const Demo = () => {
      const [decimals, setDecimals] = useState<number | undefined>();
      return (
        <div className="max-w-xs rounded-md border border-border bg-card p-3">
          <FieldGroup title="Panel">
            <FormRow label="Title" size="sm">
              <Input className="h-8 text-sm" defaultValue="Latency" />
            </FormRow>
          </FieldGroup>
          <FieldGroup title="Standard options">
            <FormRow label="Decimals" size="sm">
              <NumberInput size="sm" value={decimals} onChange={setDecimals} optional placeholder="auto" />
            </FormRow>
          </FieldGroup>
        </div>
      );
    };
    return <Demo />;
  },
};
