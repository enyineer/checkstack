import type { Meta, StoryObj } from "@storybook/react";
import { Button } from "../src/components/Button";
import { EventDetailLayout } from "../src/components/EventDetailLayout";
import { SectionCard } from "../src/components/SectionCard";
import { StatusBadge } from "../src/components/status/StatusBadge";
import { LightAndDarkPanes } from "./support/ThemePane";

const updates = (
  <SectionCard title="Status updates" action={<Button size="sm" variant="secondary">Add update</Button>}>
    <p className="p-4 text-sm">We are looking into it.</p>
  </SectionCard>
);

const meta: Meta<typeof EventDetailLayout> = {
  title: "Components/Layout/EventDetailLayout",
  component: EventDetailLayout,
  tags: ["autodocs"],
  args: {
    figure: { label: "Duration so far", value: "2 h 5 min" },
    badge: <StatusBadge status="down" label="Critical" />,
    facts: [{ label: "Started", value: "Jun 1, 2026, 2:00 PM" }],
    description: <p className="text-sm">Orders fail at the last step.</p>,
    updates,
    systems: [
      { id: "a", label: "Checkout API", to: "/systems/a" },
      { id: "b", label: "Payments", to: "/systems/b" },
    ],
  },
};

export default meta;
type Story = StoryObj<typeof EventDetailLayout>;

export const Default: Story = { render: (args) => <LightAndDarkPanes><EventDetailLayout {...args} /></LightAndDarkPanes> };

/** Planned, with a start and an end, every optional section, and the access note last. */
export const EverySection: Story = {
  args: {
    figure: { label: "Length", value: "1 h" },
    badge: undefined,
    facts: [
      { label: "Starts", value: "Jun 1, 2026, 2:00 PM" },
      { label: "Ends", value: "Jun 1, 2026, 3:00 PM" },
    ],
    related: (
      <SectionCard title="Linked problems">
        <p className="p-4 text-sm">Health check failing: Checkout API</p>
      </SectionCard>
    ),
    links: (
      <SectionCard title="Links">
        <p className="p-4 text-sm">Runbook</p>
      </SectionCard>
    ),
    access: <p className="text-sm text-muted-foreground">Managed by Payments</p>,
  },
};

export const OnAPhone: Story = {
  render: (args) => (
    <div className="w-full max-w-80">
      <EventDetailLayout {...args} />
    </div>
  ),
};
