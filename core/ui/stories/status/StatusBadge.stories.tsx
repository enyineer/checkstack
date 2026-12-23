import type { Meta, StoryObj } from "@storybook/react";
import type { StatusOrNeutral } from "@checkstack/common";
import { StatusBadge } from "../../src/components/status/StatusBadge";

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
 * At most ONE colored dimension per row: the severity owns the color here, so
 * the lifecycle is `neutral` and reads from its word alone.
 */
export const NeutralBesideAStatus: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-4">
      <StatusBadge status="down" size="sm" label="Major" />
      <StatusBadge status="neutral" size="sm" label="Investigating" />
    </div>
  ),
};
