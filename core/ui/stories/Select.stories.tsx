import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "../src/components/Select";
import { pressToOpen } from "./support/play";

const meta: Meta = {
  title: "Components/Inputs/Select",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

const Demo = () => {
  const [value, setValue] = useState("");
  return (
    <div className="max-w-xs">
      <Select value={value} onValueChange={setValue}>
        <SelectTrigger aria-label="Environment">
          <SelectValue placeholder="Pick an environment" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="prod">Production</SelectItem>
          <SelectItem value="staging">Staging</SelectItem>
          <SelectItem value="dev">Development</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
};

export const Default: Story = {
  render: () => <Demo />,
  play: pressToOpen({ name: "Environment", role: "combobox" }),
};

const GroupedDemo = () => {
  const [value, setValue] = useState("");
  return (
    <div className="max-w-xs">
      <Select value={value} onValueChange={setValue}>
        <SelectTrigger aria-label="Region">
          <SelectValue placeholder="Pick a region" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectLabel>Europe</SelectLabel>
            <SelectItem value="eu-west">EU West</SelectItem>
            <SelectItem value="eu-central">EU Central</SelectItem>
          </SelectGroup>
          <SelectSeparator />
          <SelectGroup>
            <SelectLabel>North America</SelectLabel>
            <SelectItem value="us-east">US East</SelectItem>
            <SelectItem value="us-west">US West</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
};

/** Options grouped under labels, with a separator between groups. */
export const Grouped: Story = {
  render: () => <GroupedDemo />,
  play: pressToOpen({ name: "Region", role: "combobox" }),
};
