import type { Meta, StoryObj } from "@storybook/react";
import { Badge } from "../src/components/Badge";

const meta: Meta<typeof Badge> = {
  title: "Components/Display/Badge",
  component: Badge,
  tags: ["autodocs"],
  argTypes: {
    variant: {
      control: "select",
      options: ["default", "secondary", "destructive", "outline"],
    },
  },
  args: {
    children: "Badge",
    variant: "default",
  },
};

export default meta;
type Story = StoryObj<typeof Badge>;

export const Default: Story = {};

export const Variants: Story = {
  render: () => (
    <div className="flex flex-wrap gap-2">
      <Badge variant="default">Default</Badge>
      <Badge variant="secondary">Secondary</Badge>
      <Badge variant="destructive">Destructive</Badge>
      <Badge variant="outline">Outline</Badge>
    </div>
  ),
};

/** `size="sm"`, `mono` and `truncate`; `as="span"` inside a sentence. */
export const SmallMonoTruncate: Story = {
  render: () => (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Badge size="sm" variant="outline">small</Badge>
        <Badge size="sm" mono variant="outline">v1.36.0</Badge>
        <Badge mono>GET</Badge>
      </div>
      <div className="w-32">
        <Badge truncate variant="outline">a-very-long-environment-name</Badge>
      </div>
      <p className="text-sm">
        Deployed to <Badge as="span" size="sm" variant="outline">production</Badge> today.
      </p>
    </div>
  ),
};
