import type { Meta, StoryObj } from "@storybook/react";
import { LogOut, Settings, User } from "lucide-react";
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "../src/components/Menu";

const meta: Meta = {
  title: "Components/Overlays/Menu (Dropdown items)",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

export const Items: Story = {
  render: () => (
    <div
      role="menu"
      aria-label="Account menu"
      className="w-64 rounded-md border border-border bg-popover p-1 shadow-md"
    >
      <DropdownMenuLabel>Account</DropdownMenuLabel>
      <DropdownMenuItem icon={<User className="h-4 w-4" />}>
        Profile
      </DropdownMenuItem>
      <DropdownMenuItem
        icon={<Settings className="h-4 w-4" />}
        description="Theme, notifications, integrations"
      >
        Settings
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem icon={<LogOut className="h-4 w-4" />}>
        Sign out
      </DropdownMenuItem>
    </div>
  ),
};

/** Disabled with a reason, destructive tone, dense rows and a selected (checked) choice. */
export const States: Story = {
  render: () => (
    <div
      role="menu"
      aria-label="Row actions"
      className="w-64 rounded-md border border-border bg-popover p-1 shadow-md"
    >
      <DropdownMenuItem selected>Last 24 hours</DropdownMenuItem>
      <DropdownMenuItem selected={false}>Last 7 days</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem dense>Rename</DropdownMenuItem>
      <DropdownMenuItem dense disabled disabledReason="You cannot edit this system">
        Edit
      </DropdownMenuItem>
      <DropdownMenuItem dense tone="destructive">
        Delete
      </DropdownMenuItem>
    </div>
  ),
};
