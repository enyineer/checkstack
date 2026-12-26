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

/** Options that need a word of explanation: the closed field shows the name alone. */
export const WithDescriptions: Story = {
  render: () => (
    <div className="max-w-xs pb-72">
      <Select defaultValue="viewer">
        <SelectTrigger aria-label="Role">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="viewer" description="Sees systems and their status.">
            Viewer
          </SelectItem>
          <SelectItem value="editor" description="Also changes systems, checks and automations.">
            Editor
          </SelectItem>
          <SelectItem
            value="long"
            description="A long name without a space wraps instead of leaving the screen."
          >
            checkstack-production-eu-central-1-payments-service-account
          </SelectItem>
        </SelectContent>
      </Select>
    </div>
  ),
  play: pressToOpen({ name: "Role", role: "combobox" }),
};

/** `wrap`: a value that differs only at its end stays readable in a narrow column. */
export const LongValueWraps: Story = {
  render: () => (
    <div className="w-40">
      <Select defaultValue="ack">
        <SelectTrigger wrap aria-label="What happens next">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="ack">Acknowledge - Acknowledged. Thank you.</SelectItem>
          <SelectItem value="next">Escalate - Escalating to the next person.</SelectItem>
        </SelectContent>
      </Select>
    </div>
  ),
};
