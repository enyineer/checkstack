import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import {
  DateRangeFilter,
  type DateRange,
  getDefaultDateRange,
} from "../src/components/DateRangeFilter";

const meta: Meta<typeof DateRangeFilter> = {
  title: "Components/Inputs/DateRangeFilter",
  component: DateRangeFilter,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof DateRangeFilter>;

const Demo = ({ initial = getDefaultDateRange() }: { initial?: DateRange }) => {
  const [range, setRange] = useState<DateRange>(initial);
  return (
    <div className="space-y-3">
      <DateRangeFilter value={range} onValueChange={setRange} />
      <p className="text-xs text-muted-foreground">
        {range.startDate.toISOString()} → {range.endDate.toISOString()}
      </p>
    </div>
  );
};

export const Default: Story = { render: () => <Demo /> };

/** A range that no preset covers: two date pickers. */
export const CustomRange: Story = {
  render: () => (
    <Demo
      initial={{
        startDate: new Date("2026-03-02T09:00:00Z"),
        endDate: new Date("2026-03-20T17:00:00Z"),
      }}
    />
  ),
};

/** On a phone the dates sit below each other. */
export const CustomRangePhone: Story = {
  ...CustomRange,
  globals: { viewport: { value: "phone" } },
};
