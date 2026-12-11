import type { Meta, StoryObj } from "@storybook/react";
import { z } from "zod";
import { defineForm, defineSettings, field } from "@checkstack/common";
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
          "The form of every `defineSettings` definition, built on `SchemaForm`. The loaded value seeds the form once; labels, sections, durations and bounds come from the schema's `field.*` hints. Save is never disabled: an invalid value lists its problems above the save bar, and Discard restores the loaded value.",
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

const tokens = defineSettings({
  id: "storybook.tokens",
  version: 1,
  schema: defineForm(
    z.object({
      enabled: field.boolean({ label: "Enable the server", section: "server" }).default(true),
      accessTokenTtlSeconds: field
        .duration({
          label: "Access token lifetime",
          storedAs: "s",
          integer: true,
          presets: ["15m", "1h", "8h", "24h"],
          min: "5m",
          max: "24h",
          section: "tokens",
        })
        .default(3600),
      writeTools: field
        .enum(["off", "approve", "auto"], {
          label: "Write tools",
          labels: {
            off: { label: "Off", description: "Read-only tools only" },
            approve: { label: "Ask first", description: "Each change needs approval" },
            auto: { label: "Allow", description: "Changes apply directly" },
          },
          section: "server",
        })
        .default("approve"),
    }),
    {
      sections: [
        { id: "server", title: "Server" },
        { id: "tokens", title: "Tokens", description: "How long issued tokens stay valid." },
      ],
    },
  ),
  default: { enabled: true, accessTokenTtlSeconds: 3600, writeTools: "approve" },
});

/** Sections, a duration and a labelled enum, all declared on the schema. */
export const WithSectionsAndDuration: Story = {
  render: () => (
    <div className="max-w-xl">
      <SettingsForm
        settings={tokens}
        value={{ enabled: true, accessTokenTtlSeconds: 28_800, writeTools: "approve" }}
        onSave={() => {}}
        saveLabel="Save server settings"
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
