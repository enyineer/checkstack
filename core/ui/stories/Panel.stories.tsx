import type { Meta, StoryObj } from "@storybook/react";
import { Panel } from "../src/components/Panel";
import { EmptyHint } from "../src/components/EmptyHint";
import { Subheading } from "../src/components/Subheading";

const meta: Meta<typeof Panel> = {
  title: "Components/Layout/Panel",
  component: Panel,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof Panel>;

/** A box INSIDE a page or card: always opaque, so a page backdrop never bleeds through. */
export const Tones: Story = {
  render: () => (
    <div className="grid max-w-xl gap-3">
      <Panel>
        <Subheading>Raised</Subheading>
        <p className="mt-1 text-sm text-muted-foreground">A form fragment or a group of facts.</p>
      </Panel>
      <Panel surface="inset">
        <Subheading>Inset</Subheading>
        <p className="mt-1 text-sm text-muted-foreground">Read-only output or a note.</p>
      </Panel>
    </div>
  ),
};

export const Padding: Story = {
  render: () => (
    <div className="grid max-w-xl gap-3">
      {(["none", "sm", "md", "lg"] as const).map((padding) => (
        <Panel key={padding} padding={padding}>
          <p className="text-sm">padding: {padding}</p>
        </Panel>
      ))}
    </div>
  ),
};

/** `EmptyHint`: the one-line nothing-here note for a small part of a form. */
export const WithEmptyHint: Story = {
  render: () => (
    <Panel className="max-w-sm">
      <Subheading>Headers</Subheading>
      <div className="mt-2">
        <EmptyHint>No headers.</EmptyHint>
      </div>
    </Panel>
  ),
};
