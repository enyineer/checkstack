import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { Button } from "../src/components/Button";
import { ConfirmProvider, useConfirm } from "../src/components/ConfirmProvider";

const meta: Meta<typeof ConfirmProvider> = {
  title: "Components/Overlays/ConfirmProvider",
  component: ConfirmProvider,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof ConfirmProvider>;

const Demo = () => {
  const confirm = useConfirm();
  const [answer, setAnswer] = useState<string>("Nothing asked yet");
  return (
    <div className="space-y-3">
      <Button
        variant="destructive"
        onClick={async () => {
          const confirmed = await confirm({
            title: "Delete satellite?",
            description:
              "This will revoke its token and delete recorded health-check history.",
            confirmLabel: "Delete",
          });
          setAnswer(confirmed ? "Confirmed" : "Cancelled");
        }}
      >
        Delete satellite
      </Button>
      <p className="text-sm text-muted-foreground">{answer}</p>
    </div>
  );
};

/** `await confirm({ ... })` resolves true on confirm and false on cancel. */
export const Default: Story = {
  render: () => (
    <ConfirmProvider>
      <Demo />
    </ConfirmProvider>
  ),
};
