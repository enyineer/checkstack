import type { Meta, StoryObj } from "@storybook/react";
import { Bell, Pause, Pencil, RotateCcw, Trash } from "lucide-react";
import { RowAction, RowActionMenu, RowActions } from "../src/components/RowActions";

const meta: Meta = {
  title: "Components/Data/RowActions",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <RowActions>
      <RowAction icon={Pencil} label="Edit" onClick={() => {}} />
      <RowAction icon={Trash} label="Delete" tone="destructive" onClick={() => {}} />
    </RowActions>
  ),
};

export const WithDisabledAndTooltip: Story = {
  render: () => (
    <RowActions>
      <RowAction icon={RotateCcw} label="Regenerate secret" onClick={() => {}} />
      <RowAction
        icon={Pencil}
        label="Edit"
        disabled
        title="Managed by GitOps"
        onClick={() => {}}
      />
      <RowAction icon={Trash} label="Delete" tone="destructive" onClick={() => {}} />
    </RowActions>
  ),
};

/**
 * One visible icon, the rest in a labeled "..." menu. Targets are 40px on a
 * phone and 28px from sm up.
 */
export const WithOverflowMenu: Story = {
  render: () => (
    <RowActions>
      <RowAction icon={Pencil} label="Edit" onClick={() => {}} />
      <RowActionMenu
        items={[
          { label: "Follow", icon: Bell, onClick: () => {} },
          { label: "Pause checks", icon: Pause, onClick: () => {} },
          { label: "Delete", icon: Trash, tone: "destructive", onClick: () => {} },
        ]}
      />
    </RowActions>
  ),
};
