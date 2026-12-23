import type { Meta, StoryObj } from "@storybook/react";
import React from "react";
import { Button } from "../src/components/Button";
import {
  StepTypePicker,
  StepTypePickerDisclosure,
  type StepTypePickerTab,
} from "../src/components/step-editor";
import { press, pressToOpen } from "./support/play";

const meta: Meta<typeof StepTypePicker> = {
  title: "Components/Editors/StepTypePicker",
  component: StepTypePicker,
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "Searchable, tabbed picker for what to add to a step list. The list is an ARIA listbox; the search box keeps focus and Up / Down move the highlight, Enter adds it.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof StepTypePicker>;

const tabs: StepTypePickerTab[] = [
  {
    id: "http",
    label: "HTTP",
    searchPlaceholder: "Search HTTP steps",
    emptyText: "No HTTP step matches.",
    options: [
      {
        id: "request",
        label: "Request",
        category: "Basics",
        icon: "Globe",
        description: "Send an HTTP request",
        keywords: ["curl", "fetch"],
        facts: [{ label: "Produces", value: "statusCode, body" }],
        fields: [
          { name: "url", required: true, description: "Where to send it" },
          { name: "method" },
        ],
      },
      {
        id: "extract",
        label: "Extract",
        category: "Basics",
        icon: "Scissors",
        description: "Pull a value out of the last response into a variable",
      },
      { id: "wait", label: "Wait", category: "Timing", icon: "Timer", description: "Pause before the next step" },
    ],
  },
  {
    id: "browser",
    label: "Browser",
    searchPlaceholder: "Search browser steps",
    emptyText: "No browser step matches.",
    options: [
      { id: "goto", label: "Go to page", category: "Navigation", icon: "Compass" },
      { id: "click", label: "Click", category: "Actions", icon: "MousePointerClick" },
    ],
  },
];

const Demo: React.FC<{ tabs: StepTypePickerTab[] }> = ({ tabs: shown }) => {
  const [open, setOpen] = React.useState(false);
  const [picked, setPicked] = React.useState<string | undefined>();
  return (
    <div className="space-y-2">
      <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)}>
        Add step
      </Button>
      {picked && <p className="text-xs text-muted-foreground">Picked: {picked}</p>}
      <StepTypePicker
        open={open}
        onOpenChange={setOpen}
        title="Add step"
        description="Pick a step type"
        tabs={shown}
        onPick={(option) => setPicked(option.label)}
      />
    </div>
  );
};

export const Tabbed: Story = {
  render: () => <Demo tabs={tabs} />,
  play: pressToOpen({ name: "Add step" }),
};
export const SingleList: Story = {
  render: () => <Demo tabs={[tabs[0]!]} />,
  play: pressToOpen({ name: "Add step" }),
};

const DisclosureDemo: React.FC = () => {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="w-[420px] max-w-full">
      <StepTypePickerDisclosure
        label="Narrow the list (optional)"
        open={open}
        onOpenChange={setOpen}
      >
        <p className="text-sm text-muted-foreground">Extra controls for the picker go here.</p>
      </StepTypePickerDisclosure>
    </div>
  );
};

export const NarrowingDisclosure: Story = {
  render: () => <DisclosureDemo />,
  play: press({ name: /Narrow the list/, shows: /Extra controls/ }),
};
