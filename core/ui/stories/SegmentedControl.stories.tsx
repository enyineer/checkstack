import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { SegmentedControl } from "../src/components/SegmentedControl";

const meta: Meta<typeof SegmentedControl> = {
  title: "Components/Inputs/SegmentedControl",
  component: SegmentedControl,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof SegmentedControl>;

type Scope = "starred" | "teams" | "all";

const ScopeSwitch = () => {
  const [scope, setScope] = useState<Scope>("teams");
  return (
    <div className="flex items-center gap-3">
      <SegmentedControl<Scope>
        ariaLabel="Scope"
        value={scope}
        onValueChange={setScope}
        options={[
          { value: "starred", label: "Starred" },
          { value: "teams", label: "My teams" },
          { value: "all", label: "All" },
        ]}
      />
      <span className="text-sm text-muted-foreground">Showing: {scope}</span>
    </div>
  );
};

/** Home's scope switch: three choices, one selected. */
export const Scope: Story = {
  render: () => <ScopeSwitch />,
};

type View = "triage" | "dashboard";

const ViewSwitch = () => {
  const [view, setView] = useState<View>("triage");
  return (
    <SegmentedControl<View>
      ariaLabel="Home view"
      size="sm"
      value={view}
      onValueChange={setView}
      options={[
        { value: "triage", label: "Triage" },
        { value: "dashboard", label: "Dashboard" },
      ]}
    />
  );
};

/** Small size, two options (Home's Triage / Dashboard view switch). */
export const Small: Story = {
  render: () => <ViewSwitch />,
};

/** A disabled option keeps its place and explains itself via `title`. */
export const WithDisabledOption: Story = {
  render: () => (
    <SegmentedControl<Scope>
      ariaLabel="Scope"
      value="all"
      onValueChange={() => {
        /* static */
      }}
      options={[
        {
          value: "starred",
          label: "Starred",
          disabled: true,
          title: "Not available on this instance",
        },
        { value: "teams", label: "My teams" },
        { value: "all", label: "All" },
      ]}
    />
  ),
};
