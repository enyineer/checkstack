import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { TimeOfDayInput } from "../src/components/TimeOfDayInput";
import { Label } from "../src/components/Label";
import { setClockPreference, type ClockPreference } from "../src/formatting";

const meta: Meta<typeof TimeOfDayInput> = {
  title: "Components/Inputs/TimeOfDayInput",
  component: TimeOfDayInput,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof TimeOfDayInput>;

const Demo = ({ initial }: { initial?: string }) => {
  const [value, setValue] = useState<string | null>(initial ?? null);
  return (
    <div className="flex max-w-sm flex-col items-start gap-2">
      <Label>On-call window starts at</Label>
      <TimeOfDayInput value={value} onValueChange={setValue} />
      <pre className="text-xs text-muted-foreground">
        {JSON.stringify(value)}
      </pre>
    </div>
  );
};

export const Empty: Story = { render: () => <Demo /> };

export const Set: Story = { render: () => <Demo initial="07:30" /> };

/** Story-only: pins the clock while the story is mounted. */
const onClock =
  (clock: ClockPreference) =>
  (): (() => void) => {
    setClockPreference(clock);
    return () => setClockPreference(undefined);
  };

/** The same stored value on a 12-hour clock ("10:00 PM"). */
export const TwelveHourClock: Story = {
  beforeEach: onClock("12h"),
  render: () => <Demo initial="22:00" />,
};

/** The same stored value on a 24-hour clock ("22:00"). */
export const TwentyFourHourClock: Story = {
  beforeEach: onClock("24h"),
  render: () => <Demo initial="22:00" />,
};

export const Disabled: Story = {
  render: () => <TimeOfDayInput value="09:30" onValueChange={() => {}} disabled />,
};
