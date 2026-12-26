import type { Meta, StoryObj } from "@storybook/react";
import { RowButton } from "../src/components/RowButton";

const meta: Meta<typeof RowButton> = {
  title: "Components/Display/RowButton",
  component: RowButton,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof RowButton>;

/** A list row that is one button with free-form content; `selected` marks the current one. */
export const Rows: Story = {
  render: () => (
    <div className="w-full max-w-96 divide-y divide-border rounded-md border border-border bg-card">
      <RowButton onClick={() => {}}>
        <span className="min-w-0 flex-1 truncate font-medium">Checkout API</span>
        <span className="text-xs text-muted-foreground">9/10 healthy</span>
      </RowButton>
      <RowButton selected onClick={() => {}}>
        <span className="min-w-0 flex-1 truncate font-medium">Search index</span>
        <span className="text-xs text-muted-foreground">10/10 healthy</span>
      </RowButton>
    </div>
  ),
};
