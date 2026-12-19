import type { Meta, StoryObj } from "@storybook/react";
import { statusKindSchema, type StatusOrNeutral } from "@checkstack/common";
import { StatusPill, statusKindStyles, cn } from "../src";

const meta: Meta = {
  title: "Foundations/StatusPillMapping",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

const STATUSES: StatusOrNeutral[] = [...statusKindSchema.options, "neutral"];

/**
 * Each status of the one status model as a pill (glyph + word) next to its text
 * token, so the glyph and hue are reviewable in both light and dark themes.
 * `neutral` is a word only: no glyph, no hue.
 */
export const AllStatuses: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      {STATUSES.map((status) => (
        <div key={status} className="flex items-center gap-4">
          <StatusPill status={status}>{status}</StatusPill>
          <span className={cn("text-sm", statusKindStyles[status].text)}>
            {status}
          </span>
        </div>
      ))}
    </div>
  ),
};

/**
 * How the incident/maintenance/announcement domains map onto the status model.
 * The severity ramp is neutral(minor) -> degraded(major) -> down(critical);
 * incident status "monitoring" and maintenance "scheduled" read as a word only.
 */
const MAPPING: Array<{ label: string; status: StatusOrNeutral }> = [
  { label: "severity: minor", status: "neutral" },
  { label: "severity: major", status: "degraded" },
  { label: "severity: critical", status: "down" },
  { label: "status: monitoring / scheduled", status: "neutral" },
  { label: "status: resolved / completed", status: "up" },
  { label: "status: cancelled", status: "nodata" },
  { label: "announcement severity: info", status: "neutral" },
  { label: "announcement severity: warning", status: "degraded" },
  { label: "announcement severity: critical", status: "down" },
];

export const DomainMapping: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      {MAPPING.map(({ label, status }) => (
        <div key={label} className="flex items-center gap-3">
          <StatusPill status={status}>{status}</StatusPill>
          <span className="text-sm text-muted-foreground">{label}</span>
        </div>
      ))}
    </div>
  ),
};
