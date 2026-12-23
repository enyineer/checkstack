import type { Meta, StoryObj } from "@storybook/react";
import { OnOffBadge } from "../../src/components/OnOffBadge";
import { StatusBadge } from "../../src/components/status";

const meta: Meta<typeof OnOffBadge> = {
  title: "Status/OnOffBadge",
  component: OnOffBadge,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof OnOffBadge>;

export const On: Story = { args: { on: true } };

export const Off: Story = { args: { on: false } };

/** For table cells and cards. */
export const Small: Story = {
  render: () => (
    <div className="flex gap-4">
      <OnOffBadge on size="sm" />
      <OnOffBadge on={false} size="sm" />
    </div>
  ),
};

/** On says nothing about working: that is a second badge, when it is known. */
export const NextToHealth: Story = {
  render: () => (
    <div className="flex gap-4">
      <OnOffBadge on />
      <StatusBadge status="down" label="Not working" />
    </div>
  ),
};
