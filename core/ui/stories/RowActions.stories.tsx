import type { Meta, StoryObj } from "@storybook/react";
import { Bell, Pause, RotateCcw } from "lucide-react";
import { RowAction, RowActionCluster, RowActionMenu, RowActions, type RowActionSet } from "../src/components/RowActions";
import { pressToOpen } from "./support/play";

const meta: Meta = {
  title: "Components/Data/RowActions",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <RowActions>
      <RowAction kind="edit" name="Checkout API" onClick={() => {}} />
      <RowAction kind="delete" name="Checkout API" onClick={() => {}} />
    </RowActions>
  ),
};

export const WithDisabledAndTooltip: Story = {
  render: () => (
    <RowActions>
      <RowAction icon={RotateCcw} label="Regenerate secret" name="Checkout API" onClick={() => {}} />
      <RowAction
        kind="edit"
        name="Checkout API"
        disabled
        title="Managed in Git. Change it in the repository."
        onClick={() => {}}
      />
      <RowAction kind="delete" name="Checkout API" onClick={() => {}} />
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
      <RowAction kind="edit" name="Checkout API" onClick={() => {}} />
      <RowActionMenu
        items={[
          { label: "Follow", icon: Bell, onClick: () => {} },
          { label: "Pause", icon: Pause, onClick: () => {} },
          { kind: "delete", onClick: () => {} },
        ]}
      />
    </RowActions>
  ),
  play: pressToOpen({ name: "More actions" }),
};

const actions: RowActionSet = {
  primary: { kind: "edit", onClick: () => {} },
  more: [
    { label: "Pause", icon: Pause, onClick: () => {} },
    { kind: "delete", onClick: () => {} },
  ],
};
const locked: RowActionSet = {
  primary: { kind: "edit", disabledReason: "Managed in Git", onClick: () => {} },
  more: [{ kind: "delete", disabledReason: "Managed in Git", onClick: () => {} }],
};

/** Actions as data, as a list draws them in its table. */
export const Cluster: Story = {
  render: () => <RowActionCluster set={actions} name="checkout" />,
};

/** The same on a card: a labeled button, and the reason in words when it is off. */
export const ClusterOnACard: Story = {
  render: () => (
    <div className="max-w-xs space-y-3 rounded-lg border border-border bg-card p-3">
      <RowActionCluster set={actions} name="checkout" labeled />
      <RowActionCluster set={locked} name="billing" labeled />
    </div>
  ),
};
