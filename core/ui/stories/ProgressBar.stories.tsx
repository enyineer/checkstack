import type { Meta, StoryObj } from "@storybook/react";
import { ProgressBar } from "../src/components/ProgressBar";

const meta: Meta<typeof ProgressBar> = {
  title: "Components/Display/ProgressBar",
  component: ProgressBar,
  tags: ["autodocs"],
  args: { value: 42, ariaLabel: "Storage used" },
};

export default meta;
type Story = StoryObj<typeof ProgressBar>;

export const Default: Story = {};

/** Tone by threshold only; the value is also written next to the bar. */
export const Tones: Story = {
  render: () => (
    <div className="max-w-sm space-y-3">
      {(["neutral", "success", "warning", "danger", "info"] as const).map((tone, index) => (
        <div key={tone} className="space-y-1">
          <p className="text-xs text-muted-foreground">{tone}: {(index + 1) * 18}%</p>
          <ProgressBar value={(index + 1) * 18} tone={tone} ariaLabel={`Tone ${tone}`} />
        </div>
      ))}
    </div>
  ),
};

export const Small: Story = {
  render: () => (
    <div className="max-w-sm">
      <ProgressBar value={3} max={10} size="sm" ariaLabel="Budget used" valueText="3 of 10 hours" />
    </div>
  ),
};
