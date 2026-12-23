import type { Meta, StoryObj } from "@storybook/react";
import { InstanceScopeBanner } from "../src/components/InstanceScopeBanner";

const meta: Meta<typeof InstanceScopeBanner> = {
  title: "Components/Feedback/InstanceScopeBanner",
  component: InstanceScopeBanner,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof InstanceScopeBanner>;

export const OneServer: Story = {
  args: { scope: "instance", subject: "queue" },
};

export const OneServerCache: Story = {
  args: { scope: "instance", subject: "cache" },
};

/** All servers share one queue: there is nothing to say. */
export const AllServers: Story = {
  args: { scope: "cluster", subject: "queue" },
  parameters: {
    rendersNothing: "All servers share one queue, so there is nothing to warn about.",
  },
};
