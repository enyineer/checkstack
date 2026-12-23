import type { Meta, StoryObj } from "@storybook/react";
import type { JobSummaryDto } from "@checkstack/queue-common";
import { JobsTableBody } from "../src/components/JobsTable";

/**
 * The job table of the queue page. A job is named by what it does; the queue
 * name stays out of sight.
 */
const meta: Meta<typeof JobsTableBody> = {
  title: "Queue/Job table",
  component: JobsTableBody,
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <div className="rounded-lg border border-border bg-card p-4">
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = StoryObj<typeof JobsTableBody>;

const MINUTE = 60_000;
const at = (offset: number) => new Date(Date.now() + offset);

const job = (over: Partial<JobSummaryDto> & Pick<JobSummaryDto, "id" | "label">): JobSummaryDto => ({
  name: "storage-gc",
  state: "delayed",
  enqueuedAt: at(-12 * MINUTE),
  attempts: 0,
  ...over,
});

const common = { page: 1, onPageChange: () => {} };

/** Every repeating job with its next run, the soonest first. */
export const Scheduled: Story = {
  args: {
    ...common,
    state: "scheduled",
    data: {
      total: 4,
      hasMore: false,
      items: [
        job({ id: "1", label: "Run a health check", nextRunAt: at(20_000) }),
        job({ id: "2", label: "Look for SLOs that lose time", nextRunAt: at(5.2 * MINUTE) }),
        job({ id: "3", label: "Delete unused files", nextRunAt: at(3.1 * 60 * MINUTE) }),
        job({ id: "4", label: "Delete old notifications", nextRunAt: at(26 * 60 * MINUTE) }),
      ],
    },
  },
};

/** A failed job says why, and how often it was tried. */
export const Failed: Story = {
  args: {
    ...common,
    state: "failed",
    data: {
      total: 1,
      hasMore: false,
      items: [
        job({
          id: "1",
          label: "Pass on an event: incident created",
          state: "failed",
          attempts: 3,
          startedAt: at(-2 * MINUTE),
          finishedAt: at(-2 * MINUTE + 1449),
          failedReason: "The mail server did not answer within 10 seconds.",
        }),
      ],
    },
  },
};
