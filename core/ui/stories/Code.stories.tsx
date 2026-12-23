import type { Meta, StoryObj } from "@storybook/react";
import { CodeBlock, InlineCode } from "../src/components/CodeBlock";
import { Kbd } from "../src/components/Kbd";

const meta: Meta<typeof CodeBlock> = {
  title: "Components/Display/CodeBlock",
  component: CodeBlock,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof CodeBlock>;

const SAMPLE = JSON.stringify(
  { status: 200, headers: { "content-type": "application/json" }, body: { ok: true } },
  undefined,
  2,
);

export const Default: Story = {
  args: { code: SAMPLE, ariaLabel: "Response body" },
};

export const WithCopy: Story = {
  args: { code: "bun add @checkstack/ui", ariaLabel: "Install command", copyLabel: "Install command" },
};

export const WrappedAndTall: Story = {
  args: {
    code: "A long single line that wraps instead of scrolling sideways. ".repeat(6),
    ariaLabel: "Output",
    wrap: true,
    maxHeight: "sm",
  },
};

/** Lines longer than a phone wrap there and scroll sideways on a wide screen. */
export const LongLines: Story = {
  args: {
    code: [
      "docker run -d --name checkstack-satellite --restart unless-stopped \\",
      "  -e CHECKSTACK_CORE_URL=https://checkstack.example.com -e CHECKSTACK_SATELLITE_CLIENT_ID=3f0c \\",
      "  ghcr.io/enyineer/checkstack-satellite:latest",
    ].join("\n"),
    ariaLabel: "Deploy command",
    copyLabel: "Deploy command",
  },
};

export const InlineAndKeys: Story = {
  render: () => (
    <p className="text-sm">
      Pass <InlineCode>--force</InlineCode> to skip the check. Press <Kbd>Ctrl</Kbd> <Kbd>K</Kbd>{" "}
      to open the palette, or <Kbd>Esc</Kbd> to close it.
    </p>
  ),
};
