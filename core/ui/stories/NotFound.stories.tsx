import type { Meta, StoryObj } from "@storybook/react";
import {
  NotFound,
  PageNotFound as PageNotFoundPage,
} from "../src/components/NotFound";
import { PageWayOut } from "../src/components/pageWayOut";

const meta: Meta<typeof NotFound> = {
  title: "Components/Feedback/NotFound",
  component: NotFound,
  tags: ["autodocs"],
  args: { subject: "system", backTo: { label: "systems", to: "/systems" } },
};

export default meta;
type Story = StoryObj<typeof NotFound>;

/** An object that is missing, or that the person may not see: the same page. */
export const MissingObject: Story = {};

export const Phone: Story = {
  args: {
    subject: "notification channel",
    backTo: { label: "notification channels", to: "/settings/notifications" },
  },
  globals: { viewport: { value: "phone" } },
  render: (args) => (
    <div className="max-w-[320px]">
      <NotFound {...args} />
    </div>
  ),
};

/** An address that leads nowhere. */
export const PageNotFound: Story = { render: () => <PageNotFoundPage /> };

/** The ways out every such page ends with: Home, and back when there is a page to go back to. */
export const WaysOut: StoryObj = {
  render: () => (
    <div className="flex flex-wrap gap-2">
      <PageWayOut />
    </div>
  ),
};
