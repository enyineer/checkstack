import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { Button } from "../src/components/Button";
import { Dialog, DialogPortal } from "../src/components/Dialog";
import { ModalScrim } from "../src/components/ModalScrim";
import { pressToOpen } from "./support/play";

/**
 * The backdrop `DialogContent` and `SheetContent` render behind themselves.
 * It uses the `scrim` token. A modal on top of another one lays a second,
 * lighter veil over it (see Dialog / Dialog Over Dialog). Pages never mount it
 * directly.
 */
const meta: Meta = {
  title: "Components/Overlays/ModalScrim",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

const ScrimDemo = () => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Show scrim
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPortal>
          <ModalScrim />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Scrim"
            className="fixed left-1/2 top-1/2 z-[60] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border bg-card p-4 shadow-lg"
          >
            <p className="mb-3 text-sm">The page behind is veiled by the scrim.</p>
            <Button onClick={() => setOpen(false)}>Close</Button>
          </div>
        </DialogPortal>
      </Dialog>
    </>
  );
};

export const Default: Story = {
  render: () => <ScrimDemo />,
  play: pressToOpen({ name: "Show scrim" }),
};
