import type { Meta, StoryObj } from "@storybook/react";
import { Inbox } from "lucide-react";
import { Button } from "../src/components/Button";
import { EmptyState } from "../src/components/EmptyState";
import { StatusBadge } from "../src/components/status/StatusBadge";
import { LoadingSpinner } from "../src/components/LoadingSpinner";

const meta: Meta = {
  title: "Components/Feedback/Status & Empty",
  tags: ["autodocs"],
};

export default meta;

type Story = StoryObj;

export const StatusBadges: Story = {
  render: () => (
    <div className="flex flex-wrap gap-3">
      <StatusBadge status="up" />
      <StatusBadge status="degraded" />
      <StatusBadge status="down" />
      <StatusBadge status="up" size="sm" />
    </div>
  ),
};

export const Spinner: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <LoadingSpinner />
      <span className="text-sm text-muted-foreground">Loading…</span>
    </div>
  ),
};

export const Empty: Story = {
  render: () => (
    <EmptyState
      title="No health checks yet"
      description="Plugins can register checks at runtime. Create one to see it here."
      icon={<Inbox className="h-10 w-10" />}
      actions={<Button>Create check</Button>}
    />
  ),
};
