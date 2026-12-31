import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { DateTimePicker } from "../src/components/DateTimePicker";
import { pressToOpen } from "./support/play";

const meta: Meta<typeof DateTimePicker> = {
  title: "Components/Inputs/DateTimePicker",
  component: DateTimePicker,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof DateTimePicker>;

const Demo = () => {
  const [value, setValue] = useState<Date | null>(new Date());
  return (
    <div className="space-y-3 max-w-md">
      <DateTimePicker value={value} onValueChange={setValue} />
      <p className="text-xs text-muted-foreground">
        {value ? value.toISOString() : "no date"}
      </p>
    </div>
  );
};

export const Default: Story = {
  render: () => <Demo />,
  play: pressToOpen({ name: "Open calendar" }),
};

const LimitedDemo = () => {
  const [value, setValue] = useState<Date | null>(new Date());
  const day = 86_400_000;
  return (
    <div className="space-y-3 max-w-md">
      <DateTimePicker
        value={value}
        onValueChange={setValue}
        minDate={new Date(Date.now() - 7 * day)}
        maxDate={new Date(Date.now() + 7 * day)}
      />
    </div>
  );
};

/** Days outside the limits are disabled; a typed one is flagged. */
export const WithLimits: Story = {
  render: () => <LimitedDemo />,
  play: pressToOpen({ name: "Open calendar" }),
};
