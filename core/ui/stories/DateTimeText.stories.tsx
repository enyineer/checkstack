import type { Meta, StoryObj } from "@storybook/react";
import { DateTimeText } from "../src/components/DateTimeText";

const meta: Meta<typeof DateTimeText> = {
  title: "Components/Display/DateTimeText",
  component: DateTimeText,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof DateTimeText>;

const fiveMinutesAgo = new Date(Date.now() - 5 * 60_000);

/** Relative, with the full date on hover. Never wraps, even in a narrow column. */
export const Relative: Story = {
  render: () => (
    <div className="w-24 border border-border p-2 text-sm">
      <DateTimeText value={fiveMinutesAgo} />
    </div>
  ),
};

export const FullDateTime: Story = {
  render: () => (
    <div className="w-24 border border-border p-2 text-sm">
      <DateTimeText value={fiveMinutesAgo} mode="datetime" />
    </div>
  ),
};

export const DateOnly: Story = {
  render: () => <DateTimeText value={fiveMinutesAgo} mode="date" />,
};
