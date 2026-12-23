import type { Meta, StoryObj } from "@storybook/react";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { DeleteIconButton, IconButton } from "../src/components/IconButton";
import { CopyButton } from "../src/components/CopyButton";

const meta: Meta<typeof IconButton> = {
  title: "Components/Inputs/IconButton",
  component: IconButton,
  tags: ["autodocs"],
  args: { label: "Dismiss", icon: <X /> },
};

export default meta;
type Story = StoryObj<typeof IconButton>;

export const Default: Story = {};

/** `md` 32px, `sm` 24px, `xs` 20px. The label is the name and the tooltip. */
export const Sizes: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <IconButton label="Medium" icon={<X />} size="md" />
      <IconButton label="Small" icon={<X />} size="sm" />
      <IconButton label="Extra small" icon={<X />} size="xs" />
    </div>
  ),
};

export const Variants: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <IconButton label="Move up" icon={<ArrowUp />} />
      <IconButton label="Move down" icon={<ArrowDown />} variant="secondary" />
      <IconButton label="Stop" icon={<X />} variant="destructive" />
      <IconButton label="Disabled" icon={<X />} disabled />
    </div>
  ),
};

/** The copy button: one toast wording, a check for two seconds after copying. */
export const Copy: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <CopyButton value="https://checkstack.example.com/s/abc" label="Public link" />
      <CopyButton value="https://checkstack.example.com/s/abc" label="Public link" text="Copy link" />
    </div>
  ),
};

/** Every delete button that shows an icon alone: the same bin, in red, always named. */
export const Delete: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <DeleteIconButton label="Delete Checkout API" />
      <DeleteIconButton label="Delete Payments API" size="sm" />
      <DeleteIconButton label="Delete Search" disabled />
    </div>
  ),
};
