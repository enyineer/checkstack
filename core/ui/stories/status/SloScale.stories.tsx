import type { Meta, StoryObj } from "@storybook/react";
import { SloScale } from "../../src/components/status/SloScale";
import { GraduatedScale } from "../../src/components/status/GraduatedScale";

const meta: Meta<typeof SloScale> = {
  title: "Status/SloScale",
  component: SloScale,
  tags: ["autodocs"],
  args: { remainingPercent: 72, status: "up" },
  render: (args) => (
    <div className="w-[320px]">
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
    <div className="w-[320px]">
      <GraduatedScale percent={64} status="up" marker={80} ariaLabel="Disk free: 64%" />
    </div>
  ),
};
