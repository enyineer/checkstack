import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { SearchInput } from "../src/components/SearchInput";

const meta: Meta<typeof SearchInput> = {
  title: "Components/Inputs/SearchInput",
  component: SearchInput,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof SearchInput>;

const Demo = ({ dense }: { dense?: boolean }) => {
  const [value, setValue] = useState("api");
  return (
    <div className="max-w-xs">
      <SearchInput
        value={value}
        onValueChange={setValue}
        ariaLabel="Search systems"
        placeholder="Search systems"
        controlSize={dense ? "sm" : undefined}
      />
    </div>
  );
};

export const Default: Story = { render: () => <Demo /> };
export const Dense: Story = { render: () => <Demo dense /> };
