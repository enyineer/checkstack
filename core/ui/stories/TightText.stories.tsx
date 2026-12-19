import type { Meta, StoryObj } from "@storybook/react";
import { TightText } from "../src/components/TightText";

const meta: Meta<typeof TightText> = {
  title: "Components/Typography/TightText",
  component: TightText,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof TightText>;

/** A duration and a clock time in the mono face: the unit sits close to the number. */
export const InMono: Story = {
  render: () => (
    <div className="flex flex-col gap-2 font-mono font-bold text-foreground">
      <TightText text="9 s" />
      <TightText text="04:21 PM" />
      <span className="font-sans text-xs text-muted-foreground">
        For comparison, a plain space in mono:{" "}
        <span className="font-mono">9 s</span>
      </span>
    </div>
  ),
};
