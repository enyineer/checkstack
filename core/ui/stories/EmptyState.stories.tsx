import type { Meta, StoryObj } from "@storybook/react";
import { Inbox } from "lucide-react";
import { EmptyState } from "../src/components/EmptyState";
import { Button } from "../src/components/Button";

const meta: Meta<typeof EmptyState> = {
  title: "Components/Feedback/EmptyState",
  component: EmptyState,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof EmptyState>;

export const Simple: Story = {
  args: {
    title: "No systems yet",
    description: "Create your first system to start monitoring it.",
    icon: <Inbox className="size-8" />,
  },
};

export const ChartFootprint: Story = {
  args: {
    title: "No data in range",
    description: "Widen the time range to see latency.",
    icon: <Inbox className="size-8" />,
    footprint: "chart",
  },
};

export const Coaching: Story = {
  args: {
    title: "Get started with health checks",
    description: "Three quick steps to your first monitored endpoint.",
    icon: <Inbox className="size-8" />,
    steps: ["Create a system", "Add an HTTP check", "Set the SLO target"],
    actions: <Button variant="primary">Create your first check</Button>,
  },
};

/**
 * The pattern: what it is (description), why it is empty (title + reason) and
 * ONE filled primary next step. A fresh instance never reads as healthy.
 */
export const Pattern: Story = {
  args: {
    title: "No teams yet",
    description: "Teams own systems and decide who can change them.",
    reason: "Nothing is set up yet. Create a team to give people access.",
    actions: <Button variant="primary">New team</Button>,
  },
};

/** Inside an existing card: no second border. */
export const Embedded: Story = {
  render: () => (
    <div className="max-w-xl rounded-lg border border-border bg-card p-2">
      <EmptyState
        embedded
        title="No API tokens yet"
        description="Tokens let scripts and agents call Checkstack as you."
        actions={<Button variant="primary">New token</Button>}
      />
    </div>
  ),
};
