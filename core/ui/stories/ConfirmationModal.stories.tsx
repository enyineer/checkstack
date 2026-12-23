import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { Button } from "../src/components/Button";
import { ConfirmationModal } from "../src/components/ConfirmationModal";

const meta: Meta<typeof ConfirmationModal> = {
  title: "Components/Overlays/ConfirmationModal",
  component: ConfirmationModal,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof ConfirmationModal>;

const TEXT = {
  danger: {
    title: "Delete Frankfurt?",
    message: "Its token stops working and its recorded runs are deleted. This cannot be undone.",
    confirmLabel: "Delete satellite",
  },
  warning: {
    title: "Apply this role change?",
    message: "2 people lose the right to edit systems.",
    confirmLabel: "Apply",
  },
  info: {
    title: "Resolve Checkout is slow?",
    message: "Its 12 followers are told that it is over.",
    confirmLabel: "Resolve incident",
  },
} as const;

const Demo = ({
  variant,
  isLoading = false,
}: {
  variant: "danger" | "warning" | "info";
  isLoading?: boolean;
}) => {
  const [open, setOpen] = useState(true);
  return (
    <>
      <Button
        variant={variant === "danger" ? "destructive" : "primary"}
        onClick={() => setOpen(true)}
      >
        Open {variant} modal
      </Button>
      <ConfirmationModal
        open={open}
        onOpenChange={() => setOpen(false)}
        onConfirm={() => setOpen(false)}
        title={TEXT[variant].title}
        description={TEXT[variant].message}
        confirmLabel={TEXT[variant].confirmLabel}
        pendingLabel="Deleting..."
        tone={variant}
        pending={isLoading}
      />
    </>
  );
};

export const Danger: Story = { render: () => <Demo variant="danger" /> };
export const Warning: Story = { render: () => <Demo variant="warning" /> };
export const Info: Story = { render: () => <Demo variant="info" /> };

// Built on the accessible Dialog primitive: Escape, focus trap, and focus
// restoration are inherited; while loading the modal cannot be dismissed.
export const Loading: Story = {
  render: () => <Demo variant="danger" isLoading />,
};

/** No message: nothing takes its place. */
export const WithoutMessage: Story = {
  render: () => (
    <ConfirmationModal
      open
      onOpenChange={() => {}}
      onConfirm={() => {}}
      title="Remove Alex from Payments?"
      confirmLabel="Remove member"
    />
  ),
};
