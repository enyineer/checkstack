import type { Meta, StoryObj } from "@storybook/react";
import { z } from "zod";
import { defineSettings } from "@checkstack/common";
import { SettingsForm } from "../src/components/SettingsForm";

const retention = defineSettings({
  id: "storybook.retention",
  version: 1,
  schema: z.object({
    enabled: z
      .boolean()
      .default(false)
      .describe("Enable auto-purging of old notifications"),
    retentionDays: z
      .number()
      .min(1)
      .max(365)
      .default(30)
      .describe("Number of days to retain notifications before purging"),
  }),
  default: { enabled: false, retentionDays: 30 },
});

const meta: Meta<typeof SettingsForm> = {
  title: "Components/Forms/SettingsForm",
  component: SettingsForm,
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "A plain settings form rendered from a `defineSettings` schema. The loaded value seeds the form once, fields and bounds come from the zod schema, and Save is disabled until the value is valid.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof SettingsForm>;

export const Loaded: Story = {
  render: () => (
    <div className="max-w-md">
      <SettingsForm
        settings={retention}
        value={{ enabled: true, retentionDays: 14 }}
        onSave={() => {}}
        saveLabel="Save retention"
      />
    </div>
  ),
};

export const Loading: Story = {
  render: () => (
    <div className="max-w-md">
      <SettingsForm
        settings={retention}
        value={undefined}
        onSave={() => {}}
        saveLabel="Save retention"
      />
    </div>
  ),
};
