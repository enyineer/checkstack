import type { Meta, StoryObj } from "@storybook/react";
import { SearchShortcutHint } from "../src/components/SearchShortcutHint";

const meta: Meta<typeof SearchShortcutHint> = {
  title: "Components/Navigation/SearchShortcutHint",
  component: SearchShortcutHint,
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "Platform-aware keyboard shortcut badge for the global search trigger: Command K on macOS, Ctrl+K elsewhere.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof SearchShortcutHint>;

export const Default: Story = {
  args: { className: "inline-flex gap-1 px-1.5 py-0.5" },
};
