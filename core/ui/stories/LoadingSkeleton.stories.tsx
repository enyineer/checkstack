import type { Meta, StoryObj } from "@storybook/react";
import {
  LoadingSkeleton,
  StillLoading,
  TableSkeletonRows,
} from "../src/components/LoadingSkeleton";
import { Panel } from "../src/components/Panel";
import { waitForText } from "./support/play";

const meta: Meta<typeof LoadingSkeleton> = {
  title: "Components/Feedback/LoadingSkeleton",
  component: LoadingSkeleton,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof LoadingSkeleton>;

/** A list page. After three seconds every kind says "Still loading...". */
export const Table: Story = { args: { kind: "table" } };
export const Cards: Story = { args: { kind: "cards" } };
export const Detail: Story = { args: { kind: "detail" } };
export const Form: Story = { args: { kind: "form" } };

/** The rows alone, for a table that already has its box. */
export const RowsOnly: Story = {
  render: () => (
    <Panel padding="none">
      <p className="border-b border-border px-4 py-2 text-sm font-medium">Health checks</p>
      <TableSkeletonRows rows={3} />
    </Panel>
  ),
};

/** The line alone, under a loading frame of your own. It appears after three seconds. */
export const LineOnly: Story = {
  render: () => <StillLoading />,
  play: waitForText("Still loading..."),
};
