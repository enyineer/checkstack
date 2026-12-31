import type { Meta, StoryObj } from "@storybook/react";
import { SloTrendChart } from "../src/components/SloTrendChart";

const meta: Meta<typeof SloTrendChart> = {
  title: "SLO/SloTrendChart",
  component: SloTrendChart,
  tags: ["autodocs"],
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj<typeof SloTrendChart>;

const DAY = 86_400_000;
const START = Date.UTC(2026, 5, 1);

function snapshots({
  values,
}: {
  values: ReadonlyArray<number>;
}) {
  return values.map((availabilityPercent, i) => ({
    date: new Date(START + i * DAY),
    availabilityPercent,
    budgetRemainingPercent: Math.max(0, 100 - (100 - availabilityPercent) * 10),
  }));
}

const healthy = Array.from({ length: 30 }, (_, i) => 99.9 + ((i * 7) % 9) / 100);

/** 30 days hovering above a 99.9% target; the y-axis does not start at zero. */
export const HealthyAboveTarget: Story = {
  args: { snapshots: snapshots({ values: healthy }), target: 99.9 },
  render: (args) => (
    <div className="max-w-2xl rounded-lg border bg-card p-4">
      <SloTrendChart {...args} />
    </div>
  ),
};

/** One bad day pulls the line under the dashed target. */
export const BreachingDay: Story = {
  args: {
    snapshots: snapshots({ values: healthy.map((v, i) => (i === 17 ? 98.2 : v)) }),
    target: 99.9,
  },
  render: HealthyAboveTarget.render,
};

/** A single snapshot draws a dot, not an empty card. */
export const SingleSnapshot: Story = {
  args: { snapshots: snapshots({ values: [99.97] }), target: 99.9 },
  render: HealthyAboveTarget.render,
};

export const NoSnapshots: Story = {
  args: { snapshots: [], target: 99.9 },
  render: HealthyAboveTarget.render,
};

/** Perfect availability: all values 100, flat line, ticks still readable. */
export const AllPerfect: Story = {
  args: { snapshots: snapshots({ values: Array.from({ length: 30 }, () => 100) }), target: 99.9 },
  render: HealthyAboveTarget.render,
};

/** A low target (95%) and a rough month: the axis grows to include the target and the dips. */
export const LowTargetRoughMonth: Story = {
  args: {
    snapshots: snapshots({
      values: Array.from({ length: 30 }, (_, i) => 96 - ((i * 13) % 8) * 0.9),
    }),
    target: 95,
  },
  render: HealthyAboveTarget.render,
};

/** Dark theme. */
export const Dark: Story = {
  args: { snapshots: snapshots({ values: healthy }), target: 99.9 },
  parameters: { themePane: "dark" },
  render: (args) => (
    <div className="max-w-2xl rounded-lg border bg-card p-4">
      <SloTrendChart {...args} />
    </div>
  ),
};
