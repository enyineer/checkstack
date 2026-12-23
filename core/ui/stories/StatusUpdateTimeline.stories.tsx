import type { Meta, StoryObj } from "@storybook/react";
import { Check } from "lucide-react";
import { StatusBadge } from "../src/components/status/StatusBadge";
import { statusKindStyles } from "../src/components/status/status-styles";
import {
  StatusUpdateTimeline,
  Timeline,
  TimelineDot,
  type StatusUpdate,
} from "../src/components/StatusUpdateTimeline";

const meta: Meta = {
  title: "Components/Display/StatusUpdateTimeline",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

type IncidentStatus = "investigating" | "identified" | "monitoring" | "resolved";

/** The words a page shows for the stored values. */
const STATUS_LABELS: Record<IncidentStatus, string> = {
  investigating: "Investigating",
  identified: "Identified",
  monitoring: "Monitoring",
  resolved: "Resolved",
};

const updates: StatusUpdate<IncidentStatus>[] = [
  {
    id: "1",
    message: "We are investigating reports of elevated 5xx on /api.",
    statusChange: "investigating",
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 3),
    createdByName: "On-call",
  },
  {
    id: "2",
    message: "Identified a misconfigured rate limiter; rolling back.",
    statusChange: "identified",
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 2),
    createdByName: "On-call",
  },
  {
    id: "3",
    message: "Rollback completed. Monitoring error rate.",
    statusChange: "monitoring",
    createdAt: new Date(Date.now() - 1000 * 60 * 60),
    createdByName: "On-call",
  },
  {
    id: "4",
    message: "Resolved.",
    statusChange: "resolved",
    createdAt: new Date(Date.now() - 1000 * 60 * 30),
    createdByName: "On-call",
  },
];

export const Updates: Story = {
  render: () => (
    <div className="max-w-xl">
      <StatusUpdateTimeline<IncidentStatus, StatusUpdate<IncidentStatus>>
        updates={updates}
        renderStatusBadge={(status) => (
          <StatusBadge
            status={status === "resolved" ? "up" : "neutral"}
            label={STATUS_LABELS[status]}
          />
        )}
      />
    </div>
  ),
};

export const GenericTimeline: Story = {
  render: () => (
    <div className="max-w-xl">
      <Timeline
        items={updates.map((u) => ({ id: u.id, date: u.createdAt, msg: u.message }))}
        renderItem={(item) => (
          <div className="rounded-md border border-border bg-card p-3">
            <p className="text-sm">{item.msg}</p>
          </div>
        )}
      />
    </div>
  ),
};

/**
 * Custom dots through `renderDot`: `TimelineDot` owns the position on the rail,
 * the caller passes only the colour (and optionally an icon).
 */
export const CustomDots: Story = {
  render: () => (
    <div className="max-w-xl">
      <Timeline
        items={updates.map((u) => ({ id: u.id, date: u.createdAt, msg: u.message, status: u.statusChange }))}
        renderDot={(item) =>
          item.status === "resolved" ? (
            <TimelineDot className={statusKindStyles.up.fill}>
              <Check className="size-3.5 text-background" />
            </TimelineDot>
          ) : (
            <TimelineDot className={statusKindStyles.degraded.fill} />
          )
        }
        renderItem={(item) => (
          <div className="rounded-md border border-border bg-card p-3">
            <p className="text-sm">{item.msg}</p>
          </div>
        )}
      />
    </div>
  ),
};
