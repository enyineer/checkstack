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

/** All absolute modes render in the user's display time zone (Settings > Appearance). */
export const AllModes: Story = {
  render: () => (
    <dl className="grid max-w-sm grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {(["relative", "datetime", "datetime-seconds", "datetime-ms", "date", "time"] as const).map((mode) => (
        <div key={mode} className="contents">
          <dt className="text-muted-foreground">{mode}</dt>
          <dd><DateTimeText value={fiveMinutesAgo} mode={mode} /></dd>
        </div>
      ))}
    </dl>
  ),
};
