import type { Meta, StoryObj } from "@storybook/react";
import { Button } from "../src/components/Button";
import {
  Dialog,
  DialogCancel,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../src/components/Dialog";

const meta: Meta = {
  title: "Components/Overlays/Dialog",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <Dialog>
      <DialogTrigger asChild>
        <Button>Open dialog</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit display name</DialogTitle>
          <DialogDescription>
            Renaming a system updates how it appears across all dashboards.
          </DialogDescription>
        </DialogHeader>
        <div className="py-4 text-sm text-muted-foreground">
          Form contents go here.
        </div>
        <DialogFooter>
          <Button variant="ghost">Cancel</Button>
          <Button>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
};

/**
 * `anchor="top"` pins the dialog near the top edge so content that grows after
 * it opens only extends downwards. A centred dialog re-centres on every height
 * change and can swallow a click on a control that moved between mouse-down
 * and mouse-up.
 */
export const TopAnchored: Story = {
  render: () => (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="secondary">Open top-anchored dialog</Button>
      </DialogTrigger>
      <DialogContent anchor="top">
        <DialogHeader>
          <DialogTitle>Create wall link</DialogTitle>
          <DialogDescription>
            Use <code>anchor=&quot;top&quot;</code> when the content changes
            height while the dialog is open.
          </DialogDescription>
        </DialogHeader>
        <div className="py-4 text-sm text-muted-foreground">
          Sections that appear or load later grow downwards from here.
        </div>
        <DialogFooter>
          <Button variant="ghost">Cancel</Button>
          <Button>Create</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
};

export const LargeSize: Story = {
  render: () => (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="secondary">Open large dialog</Button>
      </DialogTrigger>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Large dialog</DialogTitle>
          <DialogDescription>
            Use <code>size=&quot;lg&quot;</code> for forms with many fields.
          </DialogDescription>
        </DialogHeader>
        <div className="py-4 text-sm text-muted-foreground">…</div>
      </DialogContent>
    </Dialog>
  ),
};

/** The one Cancel for every dialog footer: bordered, closes the dialog. */
export const CancelButton: StoryObj = {
  render: () => (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="secondary">Open dialog</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New application</DialogTitle>
        </DialogHeader>
        <DialogFooter>
          <DialogCancel />
          <Button>Create</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
};
