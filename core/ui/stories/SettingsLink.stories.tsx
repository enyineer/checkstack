import type { Meta, StoryObj } from "@storybook/react";
import { PUBLIC_GATE, defineSettingsPage } from "@checkstack/common";
import { SettingsLink } from "../src/components/SettingsLink";

const page = defineSettingsPage({
  pluginId: "secrets",
  icon: "KeyRound",
  id: "secrets",
  group: "organization",
  label: "Secrets",
  description: "One list for every plugin.",
  sections: [
    { id: "list", label: "Secrets", gate: PUBLIC_GATE },
    { id: "storage", label: "Storage", gate: PUBLIC_GATE },
  ],
});

const meta: Meta<typeof SettingsLink> = {
  title: "Components/Navigation/SettingsLink",
  component: SettingsLink,
  tags: ["autodocs"],
  args: { page },
};

export default meta;
type Story = StoryObj<typeof SettingsLink>;

export const InASentence: Story = {
  render: (args) => (
    <p className="text-sm text-muted-foreground">
      No tokens yet. Add one in <SettingsLink {...args} />.
    </p>
  ),
};

/** The name of the section, and a link that opens it. */
export const ToASection: Story = { ...InASentence, args: { section: "storage" } };
