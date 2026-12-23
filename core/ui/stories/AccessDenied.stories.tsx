import type { Meta, StoryObj } from "@storybook/react";
import { AccessDenied } from "../src/components/AccessDenied";

const meta: Meta<typeof AccessDenied> = {
  title: "Components/Feedback/AccessDenied",
  component: AccessDenied,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof AccessDenied>;

/** Below a page header: the header already names the page. */
export const BelowAPageHeader: Story = {};

/** The whole screen (route guard, settings shell): it names the closed page. */
export const WholePage: Story = {
  args: {
    pageTitle: "Secrets",
    reason: "You need the right to manage secrets to open this page.",
    ask: "Ask an administrator or the team that owns it.",
  },
};

export const WholePagePhone: Story = {
  args: WholePage.args,
  parameters: { viewport: { defaultViewport: "mobile1" } },
  render: (args) => (
    <div className="w-[320px]">
      <AccessDenied {...args} />
    </div>
  ),
};
