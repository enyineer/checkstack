import type { Meta, StoryObj } from "@storybook/react";
import { ActionIcon, type ActionKind } from "../src/components/ActionIcon";
import { Button } from "../src/components/Button";

const meta: Meta<typeof ActionIcon> = {
  title: "Components/Actions/ActionIcon",
  component: ActionIcon,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof ActionIcon>;

const LABELS: Readonly<Record<ActionKind, string>> = {
  edit: "Edit team",
  duplicate: "Duplicate check",
  open: "Open page",
  resolve: "Resolve incident",
  delete: "Delete team",
  remove: "Remove member",
  revoke: "Revoke token",
  uninstall: "Uninstall plugin",
};
const KINDS = Object.keys(LABELS) as ActionKind[];

/** One icon per action, for a button that says what it does. */
export const Kinds: Story = {
  render: () => (
    <div className="flex flex-wrap gap-2">
      {KINDS.map((kind) => (
        <Button key={kind} variant="secondary">
          <ActionIcon kind={kind} />
          {LABELS[kind]}
        </Button>
      ))}
    </div>
  ),
};
