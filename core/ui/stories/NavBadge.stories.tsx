import type { Meta, StoryObj } from "@storybook/react";
import { NavBadge } from "../src/components/status/NavBadge";

const meta: Meta<typeof NavBadge> = {
  title: "Components/Status/NavBadge",
  component: NavBadge,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof NavBadge>;

export const Docked: Story = {
  args: { count: 3, status: "down", label: "3 open incidents", mode: "docked" },
};

export const Degraded: Story = {
  args: { count: 2, status: "degraded", label: "2 systems need attention", mode: "docked" },
};

export const Rail: Story = {
  args: { count: 3, status: "down", label: "3 open incidents", mode: "rail" },
};
