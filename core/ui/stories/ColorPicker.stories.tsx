import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { ColorPicker } from "../src/components/ColorPicker";

const meta: Meta<typeof ColorPicker> = {
  title: "Components/Inputs/ColorPicker",
  component: ColorPicker,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof ColorPicker>;

const Demo = ({ initial = "#7c3aed" }: { initial?: string }) => {
  const [color, setColor] = useState(initial);
  return (
    <div className="space-y-3 max-w-sm">
      <ColorPicker value={color} onValueChange={setColor} />
      <p className="text-sm text-muted-foreground">Selected: <code>{color || "none"}</code></p>
    </div>
  );
};

export const Default: Story = { render: () => <Demo /> };

/** No color chosen: an empty swatch, not black. */
export const Empty: Story = { render: () => <Demo initial="" /> };
