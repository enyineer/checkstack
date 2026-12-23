import type { Meta, StoryObj } from "@storybook/react";
import { Button } from "../src/components/Button";
import { Input } from "../src/components/Input";
import { Label } from "../src/components/Label";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "../src/components/Sheet";
import { pressToOpen } from "./support/play";

const meta: Meta = {
  title: "Components/Overlays/Sheet",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="secondary">Open sheet</Button>
      </SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Edit system</SheetTitle>
          <SheetDescription>
            Slide-in side panel for secondary tasks.
          </SheetDescription>
        </SheetHeader>
        <SheetBody>
          <p className="text-sm text-muted-foreground">Form contents…</p>
        </SheetBody>
      </SheetContent>
    </Sheet>
  ),
  play: pressToOpen({ name: "Open sheet" }),
};

export const LargeSize: Story = {
  render: () => (
    <Sheet>
      <SheetTrigger asChild>
        <Button>Open large sheet</Button>
      </SheetTrigger>
      <SheetContent size="lg">
        <SheetHeader>
          <SheetTitle>Large sheet</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <p className="text-sm text-muted-foreground">
            Use <code>size=&quot;lg&quot;</code> for richer side panels.
          </p>
        </SheetBody>
      </SheetContent>
    </Sheet>
  ),
  play: pressToOpen({ name: "Open large sheet" }),
};

export const FromTheBottom: Story = {
  render: () => (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="secondary">Open bottom sheet</Button>
      </SheetTrigger>
      <SheetContent side="bottom" size="full">
        <SheetHeader>
          <SheetTitle>Edit node</SheetTitle>
          <SheetDescription>
            A phone-friendly sheet that rises from the bottom edge.
          </SheetDescription>
        </SheetHeader>
        <SheetBody>
          <p className="text-sm text-muted-foreground">Form contents…</p>
        </SheetBody>
      </SheetContent>
    </Sheet>
  ),
  play: pressToOpen({ name: "Open bottom sheet" }),
};

/**
 * The keyboard starts on the first field, or on the sheet itself when a button
 * comes first: never on "Delete", which one press of Enter would run.
 */
export const DeleteComesFirst: Story = {
  render: () => (
    <Sheet defaultOpen>
      <SheetContent side="bottom" size="full">
        <SheetHeader>
          <SheetTitle>Say something</SheetTitle>
          <SheetDescription>A step of the call flow.</SheetDescription>
        </SheetHeader>
        <SheetBody className="space-y-4">
          <Button variant="destructive" size="sm">
            Delete step
          </Button>
          <div className="grid gap-1">
            <Label htmlFor="step-name">Step name</Label>
            <Input id="step-name" defaultValue="say" />
          </div>
        </SheetBody>
      </SheetContent>
    </Sheet>
  ),
};
