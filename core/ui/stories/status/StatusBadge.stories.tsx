import type { Meta, StoryObj } from "@storybook/react";
import { AlertTriangle, Target } from "lucide-react";
import type { StatusOrNeutral } from "@checkstack/common";
import { StatusBadge } from "../../src/components/status/StatusBadge";
import { StatusIconChip } from "../../src/components/status/StatusIconChip";

const meta: Meta<typeof StatusBadge> = {
  title: "Status/StatusBadge",
  component: StatusBadge,
  tags: ["autodocs"],
  args: { status: "down" },
};

export default meta;
type Story = StoryObj<typeof StatusBadge>;

const ALL: StatusOrNeutral[] = [
  "up",
  "degraded",
  "down",
  "maintenance",
  "nodata",
  "paused",
  "neutral",
];

export const Playground: Story = {};

/** Glyph + word, no tinted background. `neutral` shows the word alone. */
export const AllStatuses: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-4">
      {ALL.map((status) => (
        <StatusBadge
          key={status}
          status={status}
          label={status === "neutral" ? "Investigating" : undefined}
        />
      ))}
    </div>
  ),
};

export const SmallAndBordered: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-4">
      <StatusBadge status="up" size="sm" />
      <StatusBadge status="down" size="sm" label="Error" />
      <StatusBadge status="degraded" bordered label="12 dropped" />
    </div>
  ),
};

/**
 * The legacy icon-only chip (the old `StatusBadge` API), kept for the system
 * state badge row until it moves to `CountPill` / glyphs.
 */
export const LegacyIconChip: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      <StatusIconChip tone="error" icon={AlertTriangle} label="Critical incident" />
      <StatusIconChip tone="warn" icon={Target} label="SLO at risk" />
    </div>
  ),
};
