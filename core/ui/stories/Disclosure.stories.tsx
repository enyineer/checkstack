import type { Meta, StoryObj } from "@storybook/react";
import { Disclosure } from "../src/components/Disclosure";

const meta: Meta<typeof Disclosure> = {
  title: "Components/Display/Disclosure",
  component: Disclosure,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof Disclosure>;

export const Uncontrolled: Story = {
  render: () => (
    <Disclosure label="More options" summary="3 hidden fields">
      <p className="mt-2 text-sm text-muted-foreground">
        Rarely changed settings live here.
      </p>
    </Disclosure>
  ),
};

/** On a phone a summary goes below a long label in one piece. */
export const LongLabel: Story = {
  render: () => (
    <div className="max-w-xs rounded-lg border border-border bg-card p-3">
      <Disclosure
        label={'Reported by automation "Watch the nightly export"'}
        summary="1 affected, 1 recovered"
      >
        <p className="mt-2 text-sm text-muted-foreground">Rows exported: 0</p>
      </Disclosure>
    </div>
  ),
};

export const OpenByDefault: Story = {
  render: () => (
    <Disclosure label="Details" defaultOpen>
      <p className="mt-2 text-sm text-muted-foreground">
        Always has a way back to closed.
      </p>
    </Disclosure>
  ),
};

/** `variant="row"`: a full-width header row with content at the far end. */
export const Row: Story = {
  render: () => (
    <div className="max-w-lg divide-y divide-border rounded-md border border-border bg-card">
      <Disclosure variant="row" label="Run 128" summary="failed" trailing={<span>3s ago</span>}>
        <p className="px-3 pb-3 text-sm text-muted-foreground">Step 2 timed out after 30 seconds.</p>
      </Disclosure>
      <Disclosure variant="row" label="Run 127" trailing={<span>1m ago</span>} defaultOpen>
        <p className="px-3 pb-3 text-sm text-muted-foreground">All steps passed.</p>
      </Disclosure>
    </div>
  ),
};
