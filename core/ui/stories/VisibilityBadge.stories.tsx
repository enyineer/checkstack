import type { Meta, StoryObj } from "@storybook/react";
import { VisibilityBadge } from "../src/components/VisibilityBadge";

/**
 * Marks a non-public status update or link. Public items render nothing, so
 * only restricted ones stand out (icon plus words, never colour alone).
 */
const meta: Meta<typeof VisibilityBadge> = {
  title: "Components/Display/VisibilityBadge",
  component: VisibilityBadge,
  tags: ["autodocs"],
  argTypes: {
    visibility: { control: "select", options: ["public", "logged_in", "internal"] },
  },
};

export default meta;
type Story = StoryObj<typeof VisibilityBadge>;

export const Internal: Story = { args: { visibility: "internal" } };
export const LoggedIn: Story = { args: { visibility: "logged_in" } };
export const Public: Story = { args: { visibility: "public" } };
