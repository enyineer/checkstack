import type { Meta, StoryObj } from "@storybook/react";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { Chip } from "../src/components/Chip";
import { ListboxOption } from "../src/components/ListboxOption";
import { Popover, PopoverContent, PopoverTrigger } from "../src/components/Popover";
import { standaloneLinkClass } from "../src/utils";
import { pressToOpen } from "./support/play";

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

/** `tone` tints the icon and the selected border from the status tokens. */
export const ToneByStatus: Story = {
  render: () => (
    <div className="flex gap-2">
      <Chip tone="danger" selected onClick={() => {}} icon={<span>!</span>}>Error</Chip>
      <Chip tone="warning" onClick={() => {}} selected={false} icon={<span>!</span>}>Warn</Chip>
      <Chip tone="neutral" onClick={() => {}} selected={false}>Debug</Chip>
    </div>
  ),
};

/**
 * A click-only chip (no `selected`) is a plain button. One that opens a popover
 * or menu says so with a `trailingIcon` chevron, which never gets cut off.
 */
export const PopoverTriggerChip: Story = {
  render: () => (
    <Popover>
      <PopoverTrigger asChild>
        <Chip trailingIcon={<ChevronDown />}>3 systems</Chip>
      </PopoverTrigger>
      <PopoverContent className="w-48">Payments, Search, Auth</PopoverContent>
    </Popover>
  ),
  play: pressToOpen({ name: "3 systems" }),
};

/** Beside a link in a line of small text. On a phone the target grows, the box does not. */
export const BesideALink: Story = {
  render: () => (
    <div className="flex w-72 flex-col gap-1 text-xs text-foreground">
      <p>checkout-api passes again.</p>
      <div className="flex items-center gap-2">
        <a href="#problem" className={standaloneLinkClass}>View problem</a>
        <Chip onClick={() => {}} trailingIcon={<ChevronDown />}>+2 updates</Chip>
      </div>
      <Chip variant="dashed" className="self-start" onClick={() => {}}>Add team</Chip>
    </div>
  ),
};

/** A long label is cut, the chevron stays. */
export const TrailingIconWithLongLabel: Story = {
  render: () => (
    <div className="w-48">
      <Chip onClick={() => {}} trailingIcon={<ChevronDown />}>
        payments-api-gateway-production-eu-central
      </Chip>
    </div>
  ),
};

/** `ListboxOption`: a row of a listbox popover (click, Enter or Space; `managedFocus` for an input-driven combobox). */
export const ListboxRows: Story = {
  render: () => (
    <div role="listbox" aria-label="Systems" className="w-64 rounded-md border border-border bg-popover p-1">
      <ListboxOption id="o1" onSelect={() => {}} description="Production" trailing={<kbd>1</kbd>}>payments-api</ListboxOption>
      <ListboxOption id="o2" onSelect={() => {}} active selected description="Staging">search-index</ListboxOption>
      <ListboxOption id="o3" onSelect={() => {}} disabled>archived-system</ListboxOption>
    </div>
  ),
};
