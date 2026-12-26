import type { Meta, StoryObj } from "@storybook/react";
import { SloScale } from "../../src/components/status/SloScale";
import { GraduatedScale } from "../../src/components/status/GraduatedScale";

const meta: Meta<typeof SloScale> = {
  title: "Status/SloScale",
  component: SloScale,
  tags: ["autodocs"],
  args: { remainingPercent: 72, status: "up" },
  render: (args) => (
    <div className="w-full max-w-[320px]">
      <SloScale {...args} />
    </div>
  ),
};

export default meta;
type Story = StoryObj<typeof SloScale>;

export const Healthy: Story = {};
export const AtRisk: Story = { args: { remainingPercent: 18, status: "degraded" } };
export const Breaching: Story = { args: { remainingPercent: 0, status: "down" } };
export const NoData: Story = { args: { remainingPercent: null, status: "nodata" } };

/** The generic ruler underneath, with a target marker. */
export const GenericWithMarker: Story = {
  render: () => (
    <div className="w-full max-w-[320px]">
      <GraduatedScale percent={64} status="up" marker={80} ariaLabel="Disk free: 64%" />
    </div>
  ),
};

/** Out-of-range input clamps to the ruler (no bar sticking out of the track). */
export const GraduatedScaleEdges: Story = {
  render: () => (
    <div className="w-full max-w-[320px] space-y-3">
      <GraduatedScale percent={0} status="down" ariaLabel="Empty: 0%" />
      <GraduatedScale percent={100} status="up" ariaLabel="Full: 100%" />
      <GraduatedScale percent={140} status="up" ariaLabel="Over range, clamped to 100%" />
      <GraduatedScale percent={-20} status="down" ariaLabel="Under range, clamped to 0%" />
      <GraduatedScale percent={null} status="nodata" ariaLabel="No data" />
      <GraduatedScale percent={99.95} status="up" marker={99.9} ariaLabel="99.95% against a 99.9% target" />
    </div>
  ),
};
