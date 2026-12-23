import type { Meta, StoryObj } from "@storybook/react";
import { Button } from "../src/components/Button";
import { ClickableCard } from "../src/components/ClickableCard";

const meta: Meta<typeof ClickableCard> = {
  title: "Components/Layout/ClickableCard",
  component: ClickableCard,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof ClickableCard>;

export const WithOwnControls: Story = {
  render: () => (
    <ClickableCard
      onActivate={() => {}}
      ariaLabel="Open Database upgrade"
      className="flex max-w-md items-center justify-between gap-3 rounded-lg border border-border bg-card p-4"
    >
      <span className="text-sm font-medium">Database upgrade</span>
      <Button size="sm" variant="secondary" onClick={() => {}}>
        Close
      </Button>
    </ClickableCard>
  ),
};
