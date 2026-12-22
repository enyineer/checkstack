import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { Chip } from "../src/components/Chip";
import { ListboxOption } from "../src/components/ListboxOption";

const meta: Meta<typeof Chip> = {
  title: "Components/Display/Chip",
  component: Chip,
  tags: ["autodocs"],
  args: { children: "Platform team" },
};

export default meta;
type Story = StoryObj<typeof Chip>;

export const Static: Story = {};

const Removable = () => {
  const [teams, setTeams] = useState(["Platform", "Payments", "Search"]);
  return (
    <div className="flex flex-wrap gap-2">
      {teams.map((team) => (
        <Chip key={team} onRemove={() => setTeams((all) => all.filter((entry) => entry !== team))}>
          {team}
        </Chip>
      ))}
      <Chip variant="dashed" onClick={() => setTeams((all) => [...all, `Team ${all.length + 1}`])}>
        Add team
      </Chip>
    </div>
  );
};

export const RemovableAndAdd: Story = { render: () => <Removable /> };

const Filters = () => {
  const [on, setOn] = useState<string[]>(["errors"]);
  const toggle = (id: string) =>
    setOn((all) => (all.includes(id) ? all.filter((entry) => entry !== id) : [...all, id]));
  return (
    <div className="flex gap-2">
      {["errors", "slow", "recent"].map((id) => (
        <Chip key={id} selected={on.includes(id)} onClick={() => toggle(id)}>
          {id}
        </Chip>
      ))}
    </div>
  );
};

export const ToggleFilters: Story = { render: () => <Filters /> };

/** `ListboxOption`: a row of a combobox popover (selected on mouse down). */
export const ListboxRows: Story = {
  render: () => (
    <div role="listbox" aria-label="Systems" className="w-64 rounded-md border border-border bg-popover p-1">
      <ListboxOption id="o1" onSelect={() => {}} description="Production">payments-api</ListboxOption>
      <ListboxOption id="o2" onSelect={() => {}} active selected description="Staging">search-index</ListboxOption>
      <ListboxOption id="o3" onSelect={() => {}} disabled>archived-system</ListboxOption>
    </div>
  ),
};
