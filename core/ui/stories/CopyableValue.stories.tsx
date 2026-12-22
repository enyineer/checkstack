import type { Meta, StoryObj } from "@storybook/react";
import { CopyableValue } from "../src/components/CopyableValue";

const meta: Meta<typeof CopyableValue> = {
  title: "Components/Data/CopyableValue",
  component: CopyableValue,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof CopyableValue>;

export const Basic: Story = {
  render: () => (
    <div className="max-w-md">
      <CopyableValue
        label="Webhook URL"
        value="https://checkstack.example.com/api/webhooks/abc123"
      />
    </div>
  ),
};

export const ShownOnceSecret: Story = {
  render: () => (
    <div className="max-w-md">
      <CopyableValue
        label="API key"
        value="example_api_key_0000_not_a_real_secret"
        shownOnce
      />
    </div>
  ),
};

export const LongCommand: Story = {
  render: () => (
    <div className="max-w-md">
      <CopyableValue
        label="Command"
        value="claude mcp add --transport http checkstack https://checkstack.example.com/api/ai/mcp"
      />
    </div>
  ),
};

export const MultilineConfig: Story = {
  render: () => (
    <div className="max-w-md">
      <CopyableValue
        label=".mcp.json"
        multiline
        value={JSON.stringify(
          {
            mcpServers: {
              checkstack: {
                type: "http",
                url: "https://checkstack.example.com/api/ai/mcp",
              },
            },
          },
          undefined,
          2,
        )}
      />
    </div>
  ),
};

export const DnsRecord: Story = {
  render: () => (
    <div className="max-w-md">
      <CopyableValue
        label="TXT record"
        value="checkstack-verify=8f3a1c2b-verify-token"
      />
    </div>
  ),
};

export const TruncatedInline: Story = {
  render: () => (
    <div className="max-w-xs">
      <CopyableValue
        label="Public link"
        inline
        truncate
        value="https://checkstack.example.com/status/acme-production-eu-west-1/incidents/very-long"
      />
    </div>
  ),
};

export const ScrollingBlock: Story = {
  render: () => (
    <div className="max-w-md">
      <CopyableValue
        label="Config"
        multiline
        maxHeight="sm"
        value={Array.from({ length: 20 }, (_, index) => `line_${index + 1}: value`).join("\n")}
      />
    </div>
  ),
};
