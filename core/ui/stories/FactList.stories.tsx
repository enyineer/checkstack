import type { Meta, StoryObj } from "@storybook/react";
import { FactList } from "../src/components/FactList";

const meta: Meta<typeof FactList> = {
  title: "Components/Data/FactList",
  component: FactList,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof FactList>;

export const Default: Story = {
  args: {
    facts: [
      { label: "Depth", value: 128 },
      { label: "Oldest job", value: "42s" },
      { label: "Queue", value: <code>healthcheck</code> },
    ],
  },
};

export const OptionalFacts: Story = {
  args: {
    facts: [
      { label: "Depth", value: 128 },
      false,
      undefined,
      null,
      { label: "Oldest job", value: "42s" },
    ],
  },
};

export const SmallMono: Story = {
  args: {
    size: "sm",
    mono: true,
    labelWidth: "8rem",
    facts: [
      { label: "Host", value: "db-1.internal" },
      { label: "Version", value: "16.3" },
      { label: "Region", value: "eu-west-1" },
    ],
  },
};

export const StackedColumns: Story = {
  args: {
    layout: "stacked",
    columns: 3,
    facts: [
      { label: "Uptime", value: "99.98%" },
      { label: "Incidents", value: 2 },
      { label: "MTTR", value: "14m" },
    ],
  },
};

export const Divided: Story = {
  args: {
    divided: true,
    facts: [
      { label: "Retention", value: "30 days" },
      { label: "Interval", value: "1 minute" },
      { label: "Timeout", value: "10 seconds" },
    ],
  },
};

/** A wide label column takes half a phone's row: there the label goes above its value. */
export const WideLabelsPhone: Story = {
  args: {
    divided: true,
    labelWidth: "12rem",
    facts: [
      { label: "Failing after", value: "2 failed runs in a row" },
      { label: "Raw runs are kept", value: "7 days, then hourly summaries for 30 days" },
    ],
  },
  globals: { viewport: { value: "phone" } },
};
