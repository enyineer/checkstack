import type { Meta, StoryObj } from "@storybook/react";
import { statusKindSchema, type StatusOrNeutral } from "@checkstack/common";
import { StatusBadge, statusKindStyles, cn } from "../src";

const meta: Meta = {
  title: "Foundations/StatusMapping",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

const STATUSES: StatusOrNeutral[] = [...statusKindSchema.options, "neutral"];

/**
 * Each status of the one status model as a badge (glyph + word) next to its text
 * token, so the glyph and hue are reviewable in both light and dark themes.
 * `neutral` is a word only: no glyph, no hue.
 */
export const AllStatuses: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      {STATUSES.map((status) => (
        <div key={status} className="flex items-center gap-4">
          <StatusBadge status={status} label={status === "neutral" ? "Any word" : undefined} />
          <span className={cn("font-mono text-sm", statusKindStyles[status].text)}>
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
const MAPPING: Array<{ stored: string; word: string; status: StatusOrNeutral }> = [
  { stored: "severity: minor", word: "Informational", status: "neutral" },
  { stored: "severity: major", word: "Major", status: "degraded" },
  { stored: "severity: critical", word: "Critical", status: "down" },
  { stored: "status: monitoring", word: "Monitoring", status: "neutral" },
  { stored: "status: scheduled", word: "Scheduled", status: "neutral" },
  { stored: "status: resolved", word: "Resolved", status: "up" },
  { stored: "status: completed", word: "Completed", status: "up" },
  { stored: "status: cancelled", word: "Canceled", status: "nodata" },
  { stored: "announcement severity: info", word: "Info", status: "neutral" },
  { stored: "announcement severity: warning", word: "Warning", status: "degraded" },
  { stored: "announcement severity: critical", word: "Critical", status: "down" },
];

export const DomainMapping: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      {MAPPING.map(({ stored, word, status }) => (
        <div key={stored} className="flex items-center gap-3">
          <StatusBadge status={status} label={word} />
          <span className="font-mono text-sm text-muted-foreground">{stored}</span>
        </div>
      ))}
    </div>
  ),
};
