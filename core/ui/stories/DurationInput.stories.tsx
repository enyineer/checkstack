import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import {
  DurationInput,
  type DurationValue,
} from "../src/components/DurationInput";
import { Label } from "../src/components/Label";

const meta: Meta<typeof DurationInput> = {
  title: "Components/Inputs/DurationInput",
  component: DurationInput,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof DurationInput>;

const Demo = ({
  initial,
  defaultUnit,
}: {
  initial?: DurationValue;
  defaultUnit?: "seconds" | "minutes" | "hours";
}) => {
  const [value, setValue] = useState<DurationValue | null>(initial ?? null);
  return (
    <div className="max-w-sm space-y-2">
      <Label>Fire only if state holds for</Label>
      <DurationInput
        value={value}
        onValueChange={setValue}
        defaultUnit={defaultUnit}
      />
      <pre className="text-xs text-muted-foreground">
        {JSON.stringify(value)}
      </pre>
    </div>
  );
};

export const Empty: Story = { render: () => <Demo /> };

export const Minutes: Story = {
  render: () => <Demo initial={{ minutes: 30 }} />,
};

export const Hours: Story = {
  render: () => <Demo initial={{ hours: 2 }} />,
};

export const SecondsDefault: Story = {
  render: () => <Demo defaultUnit="seconds" />,
};

const NumberDemo = () => {
  const [value, setValue] = useState<number | null>(30_000);
  return (
    <div className="max-w-sm space-y-2">
      <Label htmlFor="timeout">Timeout</Label>
      <DurationInput
        id="timeout"
        storedAs="ms"
        presets={["5s", "30s", "1m", "5m"]}
        min="1s"
        max="10m"
        value={value}
        onValueChange={setValue}
      />
      <pre className="text-xs text-muted-foreground">
        {JSON.stringify(value)} (stored in milliseconds)
      </pre>
    </div>
  );
};

/** A number stored in milliseconds, with presets and bounds. */
export const StoredAsMillisecondsWithPresets: Story = {
  render: () => <NumberDemo />,
};

export const Disabled: Story = {
  render: () => (
    <DurationInput value={{ minutes: 10 }} onValueChange={() => {}} disabled />
  ),
};

const NarrowDemo = () => {
  const [value, setValue] = useState<number | null>(3_600_000);
  return (
    <div className="w-[280px]">
      <DurationInput
        storedAs="ms"
        presets={["30m", "1h", "2h", "4h", "8h", "1d"]}
        min="1m"
        value={value}
        onValueChange={setValue}
      />
    </div>
  );
};

/** 280 px, the smallest phone: the presets wrap in full rows and stay inside. */
export const NarrowWithPresets: Story = {
  render: () => <NarrowDemo />,
};
