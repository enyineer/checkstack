import type { Meta, StoryObj } from "@storybook/react";
import { NoValue } from "../src/components/NoValue";

const meta: Meta<typeof NoValue> = {
  title: "Components/Data/NoValue",
  component: NoValue,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof NoValue>;

/** No word says more than the empty place itself. */
export const Hyphen: Story = {};

/** A time that has not come yet. */
export const Never: Story = { args: { word: "Never" } };

/** A person who is not set. */
export const Nobody: Story = { args: { word: "Nobody" } };

/** In a list of facts, next to values that are there. */
export const InAList: Story = {
  render: () => (
    <dl className="grid max-w-xs grid-cols-2 gap-2 rounded-lg border border-border bg-card p-4 text-sm">
      <dt className="text-muted-foreground">Owning team</dt>
      <dd>Payments</dd>
      <dt className="text-muted-foreground">Last used</dt>
      <dd>
        <NoValue word="Never" />
      </dd>
      <dt className="text-muted-foreground">Note</dt>
      <dd>
        <NoValue />
      </dd>
    </dl>
  ),
};
