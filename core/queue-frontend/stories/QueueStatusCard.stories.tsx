import type { Meta, StoryObj } from "@storybook/react";
import type { QueueStatsDto } from "@checkstack/queue-common";
import { QueueStatusCard } from "../src/components/QueueStatusCard";
import { MISSING_QUEUE, queueNotice } from "../src/components/queueWording.logic";

/**
 * The top of the queue settings: one state, the counts and at most one box.
 */
const meta: Meta<typeof QueueStatusCard> = {
  title: "Queue/Status",
  component: QueueStatusCard,
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj<typeof QueueStatusCard>;

const own = {
  distributed: false,
  persistent: false,
  recurring: true,
  delay: true,
  priority: true,
};
const stats: QueueStatsDto = {
  pending: 12,
  delayed: 57,
  processing: 3,
  completed: 4120,
  failed: 0,
  scope: "instance",
  skipped: [],
};

/** Everything runs; the queue lives in the memory of the server. */
export const InMemory: Story = {
  args: {
    backendName: "In-memory queue",
    stats,
    severity: "none",
    notice: queueNotice({ capabilities: own, unavailableReason: undefined }),
    onRetry: () => {},
  },
};

/** Too many jobs wait, and old ones were left out: still no second box. */
export const RunningLate: Story = {
  args: {
    backendName: "BullMQ (Redis)",
    stats: {
      ...stats,
      pending: 1204,
      failed: 4,
      scope: "cluster",
      skipped: [
        {
          label: "Send a message",
          queue: "notification.deliver",
          consumerGroup: "deliver",
          count: 3,
          oldestDueAt: new Date(Date.now() - 86_400_000),
          lastSkippedAt: new Date(),
        },
      ],
    },
    severity: "warning",
    notice: undefined,
    onRetry: () => {},
  },
};

/** The plugin of the chosen queue is gone. */
export const NotWorking: Story = {
  args: {
    backendName: MISSING_QUEUE,
    stats: undefined,
    severity: "none",
    notice: queueNotice({
      capabilities: undefined,
      unavailableReason: "The active queue backend 'acme.disk' is not installed.",
    }),
    onRetry: () => {},
  },
};
