import type { Meta, StoryObj } from "@storybook/react";
import { AccessDenied, AccessDeniedPanel } from "../src/components/AccessDenied";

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
  globals: { viewport: { value: "phone" } },
  render: (args) => (
    <div className="max-w-[320px]">
      <AccessDenied {...args} />
    </div>
  ),
};

/** One part of a page, where the rest of the page still shows (`QueryErrorState`). */
export const OnePart: Story = {
  render: () => (
    <AccessDeniedPanel
      reason="You need the right to view health checks to see this list."
      ask="Ask an administrator."
    />
  ),
};
