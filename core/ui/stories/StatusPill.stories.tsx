import type { Meta, StoryObj } from "@storybook/react";
import { StatusPill } from "../src/components/StatusPill";
import type { StatusOrNeutral } from "@checkstack/common";

const meta: Meta = {
  title: "Components/Data/StatusPill",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

const STATUSES: StatusOrNeutral[] = [
  "up",
  "degraded",
  "down",
  "maintenance",
  "nodata",
  "paused",
  "neutral",
];

/**
 * One pill for every status surface. Porcelain: a status glyph AND the word,
 * no tint and no dot, so it never reads by colour alone.
 */
export const Statuses: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      {STATUSES.map((status) => (
        <StatusPill key={status} status={status}>
          {status}
        </StatusPill>
      ))}
    </div>
  ),
};

/**
 * `status="neutral"` is for a state that deliberately carries NO hue, read from
 * its label alone. Use it when the row already spends its colour on a more
 * important dimension - an incident's lifecycle is neutral because its SEVERITY
 * owns the row's hue. It drops the dot: with no hue to encode, a grey dot adds
 * nothing.
 */
export const Neutral: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <StatusPill status="down">Major</StatusPill>
      <StatusPill status="neutral">Investigating</StatusPill>
    </div>
  ),
};

/** `sm` for dense contexts - a public event card, a widget list. */
export const Sizes: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <StatusPill status="up">Default</StatusPill>
      <StatusPill status="up" size="sm">
        Small
      </StatusPill>
      <StatusPill status="neutral" size="sm">
        Small neutral
      </StatusPill>
    </div>
  ),
};
