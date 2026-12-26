import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { Toggle } from "../src/components/Toggle";

const meta: Meta<typeof Toggle> = {
  title: "Components/Inputs/Toggle",
  component: Toggle,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof Toggle>;

const InteractiveToggle = () => {
  const [checked, setChecked] = useState(false);
  return (
    <div className="flex items-center gap-3">
      <Toggle
        checked={checked}
        onCheckedChange={setChecked}
        ariaLabel="Enable feature"
      />
      <span className="text-sm">{checked ? "Enabled" : "Disabled"}</span>
    </div>
  );
};

export const Interactive: Story = {
  render: () => <InteractiveToggle />,
};

export const Disabled: Story = {
  render: () => (
    <Toggle
      checked
      disabled
      onCheckedChange={() => {
        /* readonly */
      }}
      ariaLabel="Read-only toggle"
    />
  ),
};

/**
 * One that cannot be moved is only an outline, so it never looks like one that
 * is off. Its thumb still says whether it is on.
 */
export const DisabledOnAndOff: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <Toggle checked disabled onCheckedChange={() => {}} ariaLabel="On, locked" />
      <Toggle checked={false} disabled onCheckedChange={() => {}} ariaLabel="Off, locked" />
      <Toggle checked={false} onCheckedChange={() => {}} ariaLabel="Off" />
    </div>
  ),
};

/** On is cobalt and off is gray, in both themes. Green is kept for health. */
export const OnAndOff: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <Toggle checked onCheckedChange={() => {}} ariaLabel="On" />
      <Toggle checked={false} onCheckedChange={() => {}} ariaLabel="Off" />
    </div>
  ),
};
