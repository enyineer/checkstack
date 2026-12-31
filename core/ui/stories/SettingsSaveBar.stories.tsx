import type { Meta, StoryObj } from "@storybook/react";
import { Button } from "../src/components/Button";
import { SettingsSaveBar } from "../src/components/SettingsSaveBar";

const meta: Meta<typeof SettingsSaveBar> = {
  title: "Components/Forms/SettingsSaveBar",
  component: SettingsSaveBar,
  tags: ["autodocs"],
  args: { dirty: true, onSave: () => {}, onDiscard: () => {} },
};

export default meta;
type Story = StoryObj<typeof SettingsSaveBar>;

export const Changed: Story = {};
export const Unchanged: Story = { args: { dirty: false } };
export const Saving: Story = { args: { pending: true } };
export const Blocked: Story = { args: { blockedReason: "Enter the server address" } };
export const WithTest: Story = {
  args: { children: <Button variant="secondary">Test connection</Button> },
};
/** Buttons fill the width on a phone. */
export const Phone: Story = {
  args: { children: <Button variant="secondary">Test connection</Button> },
  globals: { viewport: { value: "phone" } },
};
