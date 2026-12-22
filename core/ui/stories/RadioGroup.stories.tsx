import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { RadioGroup, RadioGroupItem } from "../src/components/RadioGroup";

const meta: Meta<typeof RadioGroup> = {
  title: "Components/Inputs/RadioGroup",
  component: RadioGroup,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof RadioGroup>;

const Demo = ({ orientation }: { orientation?: "vertical" | "horizontal" }) => {
  const [value, setValue] = useState<string | undefined>("team");
  return (
    <RadioGroup
      value={value}
      onValueChange={setValue}
      ariaLabel="Visibility"
      orientation={orientation}
    >
      <RadioGroupItem value="private" label="Private" description="Only you can see it." />
      <RadioGroupItem value="team" label="Team" description="Members of your teams." />
      <RadioGroupItem value="public" label="Public" disabled />
    </RadioGroup>
  );
};

export const Vertical: Story = { render: () => <Demo /> };
export const Horizontal: Story = { render: () => <Demo orientation="horizontal" /> };
