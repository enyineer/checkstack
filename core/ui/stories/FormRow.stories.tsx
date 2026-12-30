import type { Meta, StoryObj } from "@storybook/react";
import { userEvent, within } from "storybook/test";
import { useState } from "react";
import { Button } from "../src/components/Button";
import { FieldGroup, FormRow, FormRowAction } from "../src/components/FormRow";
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
      <FormRow label="Name" htmlFor="story-name" required error="Enter a name.">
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
            <Toggle checked={checked} onCheckedChange={setChecked} ariaLabel="Show legend" />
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
      const [decimals, setDecimals] = useState<number | null>(null);
      return (
        <div className="max-w-xs rounded-md border border-border bg-card p-3">
          <FieldGroup title="Panel">
            <FormRow label="Title" size="sm">
              <Input className="text-sm" defaultValue="Latency" />
            </FormRow>
          </FieldGroup>
          <FieldGroup title="Standard options">
            <FormRow label="Decimals" size="sm">
              <NumberInput controlSize="sm" value={decimals} onValueChange={setDecimals} optional placeholder="auto" />
            </FormRow>
          </FieldGroup>
        </div>
      );
    };
    return <Demo />;
  },
};

/** A field that may stay empty says so once, after its label. */
export const Optional: Story = {
  render: () => (
    <div className="max-w-sm space-y-4">
      <FormRow label="Name" htmlFor="story-opt-name" required>
        <Input id="story-opt-name" defaultValue="Payments" />
      </FormRow>
      <FormRow label="Description" htmlFor="story-opt-text" optional hint="Shown in the list.">
        <Input id="story-opt-text" />
      </FormRow>
    </div>
  ),
};

/** One sentence stands under the label; everything longer opens behind the "i". */
export const MoreHelp: Story = {
  render: () => (
    <div className="max-w-sm pb-48">
      <FormRow
        label="Trigger filter"
        htmlFor="story-more"
        hint="Runs only when the event matches."
        more={{
          summary: "Leave it empty to react to every event.",
          example: "trigger.payload.severity == 'critical'",
        }}
      >
        <Input id="story-more" />
      </FormRow>
    </div>
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: /Trigger filter/ }));
  },
};

/** A button after the fields of a row stands on their line, without a hand-tuned margin. */
export const WithAction: Story = {
  render: () => (
    <div className="flex max-w-lg flex-col gap-3 sm:flex-row sm:items-start">
      <FormRow label="Package" htmlFor="story-action-name" className="min-w-0 sm:flex-1">
        <Input id="story-action-name" defaultValue="lodash" />
      </FormRow>
      <FormRowAction>
        <Button className="w-full sm:w-auto">Add</Button>
      </FormRowAction>
    </div>
  ),
};
