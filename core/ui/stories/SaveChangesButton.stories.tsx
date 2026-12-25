import type { Meta, StoryObj } from "@storybook/react";
import { SaveChangesButton } from "../src/components/SaveChangesButton";

const meta: Meta<typeof SaveChangesButton> = {
  title: "Components/Forms/SaveChangesButton",
  component: SaveChangesButton,
  tags: ["autodocs"],
  args: { dirty: true, onSave: () => {} },
};

export default meta;
type Story = StoryObj<typeof SaveChangesButton>;

export const Changed: Story = {};
export const Unchanged: Story = { args: { dirty: false } };
export const Saving: Story = { args: { pending: true } };
export const Dark: Story = {
  args: { dirty: false },
  globals: { theme: "dark" },
};
