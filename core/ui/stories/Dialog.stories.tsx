import type { Meta, StoryObj } from "@storybook/react";
import { Button } from "../src/components/Button";
import { CancelButton } from "../src/components/CancelButton";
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
import { pressToOpen } from "./support/play";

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
          <DialogCancel />
          <Button>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
  play: pressToOpen({ name: "Open dialog" }),
};

/**
 * `anchor="top"` pins the dialog near the top edge so content that grows after
 * it opens only extends downwards. A centered dialog re-centers on every height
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
          <DialogCancel />
          <Button>Create</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
  play: pressToOpen({ name: "Open top-anchored dialog" }),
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
  play: pressToOpen({ name: "Open large dialog" }),
};

/**
 * The one Cancel: outlined everywhere. `DialogCancel` closes the dialog;
 * `CancelButton` is the same button outside a dialog.
 */
export const Cancel: StoryObj = {
  render: () => (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="secondary">Open dialog</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New application</DialogTitle>
        </DialogHeader>
        <CancelButton className="justify-self-start self-start">Cancel editing</CancelButton>
        <DialogFooter>
          <DialogCancel />
          <Button>Create</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
  play: pressToOpen({ name: "Open dialog" }),
};

/**
 * A dialog over a dialog: the upper one has its own veil, so the lower one
 * steps back instead of running into it.
 */
export const DialogOverDialog: Story = {
  render: () => (
    <Dialog defaultOpen>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit automation settings</DialogTitle>
          <DialogDescription>
            The name, the group and who owns this automation.
          </DialogDescription>
        </DialogHeader>
        <div className="py-24 text-sm text-muted-foreground">Form contents.</div>
        <DialogFooter>
          <DialogCancel />
          <Button>Save changes</Button>
        </DialogFooter>
        <Dialog defaultOpen>
          <DialogContent size="sm">
            <DialogHeader>
              <DialogTitle>Delete Restart checkout?</DialogTitle>
              <DialogDescription>
                Its runs are deleted too. This cannot be undone.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogCancel />
              <Button variant="destructiveSolid">Delete automation</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  ),
};
