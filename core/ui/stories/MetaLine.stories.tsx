import type { Meta, StoryObj } from "@storybook/react";
import { MetaLine } from "../src/components/MetaLine";

const meta: Meta<typeof MetaLine> = {
  title: "Components/Layout/MetaLine",
  component: MetaLine,
  tags: ["autodocs"],
  args: { facts: ["Health check failing", "Critical", "opened 5 min ago"] },
};

export default meta;
type Story = StoryObj<typeof MetaLine>;

export const Default: Story = {};

/** Where the line wraps, no dot is left at its end or start. */
export const Wrapped: Story = {
  render: (args) => (
    <div className="w-52 border border-border bg-card p-3">
      <MetaLine {...args} />
    </div>
  ),
};
