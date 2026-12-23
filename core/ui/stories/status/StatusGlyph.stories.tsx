import type { Meta, StoryObj } from "@storybook/react";
import { STATUS_WORD, type StatusKind } from "@checkstack/common";
import { StatusGlyph, statusWord } from "../../src/components/status/StatusGlyph";

const meta: Meta<typeof StatusGlyph> = {
  title: "Status/StatusGlyph",
  component: StatusGlyph,
  tags: ["autodocs"],
  args: { status: "up", size: 12 },
};

export default meta;
type Story = StoryObj<typeof StatusGlyph>;

const ALL: StatusKind[] = ["up", "degraded", "down", "maintenance", "nodata", "paused"];

export const Playground: Story = {
  render: (args) => (
    <p className="flex items-center gap-2 text-sm">
      <StatusGlyph {...args} /> {statusWord({ status: args.status })}
    </p>
  ),
};

/**
 * One shape per status, so status never depends on hue: filled square,
 * half-filled square, diamond, hatched square, dashed outline, two bars.
 */
export const AllStatuses: Story = {
  render: () => (
    <div className="grid grid-cols-[auto_auto_auto_auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
      {ALL.map((status) => (
        <div key={status} className="contents">
          <StatusGlyph status={status} size={8} />
          <StatusGlyph status={status} size={10} />
          <StatusGlyph status={status} size={12} />
          <StatusGlyph status={status} size={16} />
          <span>{STATUS_WORD[status]}</span>
        </div>
      ))}
    </div>
  ),
};
