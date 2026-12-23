import type { Meta, StoryObj } from "@storybook/react";
import { ChartTooltip } from "../../src/components/charts";
import { LightAndDarkPanes } from "../support/ThemePane";

const meta: Meta<typeof ChartTooltip> = {
  title: "Charts/ChartTooltip",
  component: ChartTooltip,
  tags: ["autodocs"],
  parameters: { layout: "centered" },
};
export default meta;
type Story = StoryObj<typeof ChartTooltip>;

export const StatusBucket: Story = {
  args: {
    title: "Apr 3, 14:00 – 15:00",
    rows: [
      { id: "ok", label: "Healthy", value: "58", tone: "success" },
      { id: "warn", label: "Degraded", value: "3", tone: "warning" },
      { id: "down", label: "Unhealthy", value: "1", tone: "danger" },
    ],
    footer: "62 runs",
  },
};

export const SingleMetric: Story = {
  args: {
    title: "Apr 3, 14:20",
    rows: [{ id: "p50", label: "p50 latency", value: "142 ms", tone: "neutral" }],
  },
};

export const NoTitle: Story = {
  args: {
    rows: [
      { id: "pass", label: "Passed", value: "97%", tone: "success" },
      { id: "fail", label: "Failed", value: "3%", tone: "danger" },
    ],
  },
};

export const LightAndDark: Story = {
  render: () => (
    <LightAndDarkPanes>
      <ChartTooltip
        title="Apr 3, 14:00 – 15:00"
        rows={[
          { id: "ok", label: "Healthy", value: "58", tone: "success" },
          { id: "down", label: "Unhealthy", value: "1", tone: "danger" },
        ]}
        footer="59 runs"
      />
    </LightAndDarkPanes>
  ),
};
