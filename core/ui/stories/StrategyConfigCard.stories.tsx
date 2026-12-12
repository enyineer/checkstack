import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import {
  StrategyConfigCard,
  type StrategyConfigCardData,
} from "../src/components/StrategyConfigCard";

const meta: Meta<typeof StrategyConfigCard> = {
  title: "Components/Forms/StrategyConfigCard",
  component: StrategyConfigCard,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof StrategyConfigCard>;

const strategy: StrategyConfigCardData = {
  id: "http-probe",
  displayName: "HTTP Probe",
  description: "Probe a public HTTP endpoint and assert a 2xx response.",
  icon: "Globe",
  enabled: true,
};

const Demo = () => {
  const [enabled, setEnabled] = useState(true);
  const [config, setConfig] = useState<Record<string, unknown>>({
    url: "https://example.com/health",
    timeoutMs: 5000,
  });
  return (
    <div className="max-w-2xl">
      <StrategyConfigCard
        strategy={{ ...strategy, enabled }}
        onToggle={async (_, next) => setEnabled(next)}
        configSections={[
          {
            id: "main",
            title: "Configuration",
            value: config,
            schema: {
              type: "object",
              required: ["url"],
              properties: {
                url: { type: "string", title: "URL", format: "uri" },
                timeoutMs: { type: "number", title: "Timeout (ms)", default: 5000 },
              },
            },
            onSave: async (next) => setConfig(next),
          },
        ]}
      />
    </div>
  );
};

export const Default: Story = { render: () => <Demo /> };

/**
 * A narrow card (a 390 phone, or beside the tour panel): the name, badges and
 * description wrap below each other and the Set up button and switch move to
 * their own row instead of squeezing the title into one word per line.
 */
export const Narrow: Story = {
  render: () => (
    <div className="w-[358px]">
      <StrategyConfigCard
        strategy={{
          id: "teams",
          displayName: "Microsoft Teams",
          description: "Send notifications to Microsoft Teams chats and channels.",
          icon: "MessageSquare",
          enabled: false,
        }}
        badges={[{ label: "Each person connects their own account", variant: "secondary" }]}
        configMissing
        useToggleSwitch
        onToggle={async () => {}}
        configSections={[
          {
            id: "main",
            title: "Configuration",
            value: {},
            schema: {
              type: "object",
              required: ["tenantId"],
              properties: { tenantId: { type: "string", title: "Tenant id" } },
            },
            onSave: async () => {},
          },
        ]}
      />
    </div>
  ),
};
