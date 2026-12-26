import type { Meta, StoryObj } from "@storybook/react";
import { Button } from "../src/components/Button";
import { DropdownMenuItem, MenuList } from "../src/components/Menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../src/components/Popover";
import { pressToOpen } from "./support/play";

const meta: Meta = {
  title: "Components/Overlays/Popover",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="secondary">Open popover</Button>
      </PopoverTrigger>
      <PopoverContent className="w-80">
        <h4 className="font-medium leading-none mb-2">Filter</h4>
        <p className="text-sm text-muted-foreground">
          Use this for filter chips, info hovers, or quick edits.
        </p>
      </PopoverContent>
    </Popover>
  ),
  play: pressToOpen({ name: "Open popover" }),
};

/** The content is padded by default, so a caller only sets the width. */
export const PeopleList: Story = {
  render: () => (
    <Popover defaultOpen>
      <PopoverTrigger asChild>
        <Button variant="secondary">Show people</Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 space-y-2">
        <p className="text-xs font-medium">People who can act on this</p>
        <p className="text-xs text-muted-foreground">Alex Meyer alex@example.com</p>
      </PopoverContent>
    </Popover>
  ),
};

/** A trigger at the screen edge: the content keeps 12px of distance from it. */
export const AtTheEdge: Story = {
  render: () => (
    <div className="-m-8">
      <Popover defaultOpen>
        <PopoverTrigger asChild>
          <Button variant="secondary">Environment</Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-64">
          <p className="text-sm">All environments</p>
        </PopoverContent>
      </Popover>
    </div>
  ),
};

/** `flush`: a menu lays out its own rows, so the popover adds no padding. */
export const FlushMenu: Story = {
  render: () => (
    <Popover defaultOpen>
      <PopoverTrigger asChild>
        <Button variant="secondary">Add</Button>
      </PopoverTrigger>
      <PopoverContent flush align="start" className="w-56">
        <p className="border-b border-border px-3 py-2 text-xs font-medium text-muted-foreground">
          Add to this dashboard
        </p>
        <MenuList ariaLabel="Add" className="p-1">
          <DropdownMenuItem>Chart</DropdownMenuItem>
          <DropdownMenuItem>Text</DropdownMenuItem>
        </MenuList>
      </PopoverContent>
    </Popover>
  ),
};
