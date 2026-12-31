import type { Meta, StoryObj } from "@storybook/react";
import { Trash } from "lucide-react";
import { DangerZone } from "../src/components/DangerZone";

const meta: Meta<typeof DangerZone> = {
  title: "Components/Feedback/DangerZone",
  component: DangerZone,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof DangerZone>;

export const Default: Story = {
  args: {
    description: "Deleting a stream permanently removes its logs and tokens. This cannot be undone.",
    actionLabel: "Delete stream",
    actionIcon: <Trash className="size-4" />,
    confirm: {
      type: "stream",
      name: "checkout-logs",
      loses: "Its logs and tokens are deleted.",
      typeToConfirm: true,
    },
    onConfirm: () => {},
  },
};

export const Pending: Story = { args: { ...Default.args, pending: true } };
