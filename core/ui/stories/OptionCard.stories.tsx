import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { Eye, Lock, Users } from "lucide-react";
import { OptionCard, OptionCardGroup } from "../src/components/OptionCard";
import { Badge } from "../src/components/Badge";

const meta: Meta<typeof OptionCardGroup> = {
  title: "Components/Inputs/OptionCard",
  component: OptionCardGroup,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof OptionCardGroup>;

const Single = () => {
  const [value, setValue] = useState("standard");
  return (
    <OptionCardGroup ariaLabel="Reporting level" columns={3} value={value} onValueChange={setValue}>
      <OptionCard value="off" icon={<Lock />} title="Off" description="Nothing is sent." />
      <OptionCard
        value="standard"
        icon={<Eye />}
        title="Standard"
        description="Counts and versions."
        badge={<Badge variant="outline">Recommended</Badge>}
      />
      <OptionCard
        value="full"
        icon={<Users />}
        title="Full"
        description="Adds feature usage."
        disabled
        disabledReason="Requires an admin"
      />
    </OptionCardGroup>
  );
};

/** One card is always selected: a radio group with arrow-key navigation. */
export const SingleChoice: Story = { render: () => <Single /> };

const Toggle = () => {
  const [values, setValues] = useState<string[]>(["email"]);
  return (
    <OptionCardGroup ariaLabel="Channels" mode="toggle" columns={2} values={values} onValuesChange={setValues}>
      <OptionCard value="email" title="Email" description="Sent to your address." />
      <OptionCard value="chat" title="Chat" description="Sent to your chat account." />
    </OptionCardGroup>
  );
};

/** Any number of cards can be on: independent toggle buttons. */
export const MultipleChoice: Story = { render: () => <Toggle /> };
