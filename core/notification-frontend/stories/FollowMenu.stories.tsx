import type { Meta, StoryObj } from "@storybook/react";
import { Checkbox, Label } from "@checkstack/ui";
import { ScrollHint } from "../src/components/follow/ScrollHint";

const ALERTS = [
  "Health status",
  "Changes of incidents and their updates",
  "Upcoming and running maintenance",
  "Reliability targets at risk or breached",
  "Unusual values (anomalies)",
  "Problems of systems it depends on",
  "Announcements for everyone who uses the payment platform",
  "Connection of the satellite",
];

/**
 * The scrolling part of the Follow menu: long names wrap, and "More
 * below" stands at the lower edge until the end.
 */
const meta: Meta<typeof ScrollHint> = {
  title: "Notifications/Follow menu",
  component: ScrollHint,
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <div className="flex h-56 w-[min(20rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-md border border-border bg-popover">
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = StoryObj<typeof ScrollHint>;

const rows = (names: string[]) => (
  <ul className="px-4 py-3">
    {names.map((name) => (
      <li key={name} className="flex min-h-8 items-center gap-2 text-sm">
        <Label className="flex min-w-0 flex-1 items-center gap-2 font-normal leading-normal">
          <Checkbox checked onCheckedChange={() => {}} />
          <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
        </Label>
      </li>
    ))}
  </ul>
);

export const MoreBelow: Story = { args: { children: rows(ALERTS) } };

/** Everything fits: no line. */
export const Fits: Story = { args: { children: rows(ALERTS.slice(0, 3)) } };
