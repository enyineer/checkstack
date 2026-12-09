import type { Meta, StoryObj } from "@storybook/react";
import { AccessDenied } from "../src/components/AccessDenied";

const meta: Meta<typeof AccessDenied> = {
  title: "Components/Feedback/AccessDenied",
  component: AccessDenied,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof AccessDenied>;

export const Default: Story = {};

export const CustomMessage: Story = {
  args: { message: "You need 'catalog.manage' to view this page." },
};

/** A settings page or guarded route: the second line says who can change it. */
export const WithWhoCanChange: Story = {
  args: {
    hint: "Only people who can manage secrets can change this. Ask an admin or the team that owns it.",
  },
};

export const WithWhoCanChangeAdminOnly: Story = {
  args: {
    hint: "Only people who can manage settings can change this. Ask an admin.",
  },
};
