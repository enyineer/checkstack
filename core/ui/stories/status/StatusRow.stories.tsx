import type { Meta, StoryObj } from "@storybook/react";
import { StatusRow } from "../../src/components/status/StatusRow";

const meta: Meta<typeof StatusRow> = {
  title: "Status/StatusRow",
  component: StatusRow,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <ul className="w-72 space-y-1.5 rounded-md border border-border bg-card p-4">
        <Story />
      </ul>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof StatusRow>;

/** A degraded dependency: glyph, name, and how long it has been degraded. */
export const Degraded: Story = {
  args: { status: "degraded", label: "postgres-payments", meta: "degraded 41m" },
};

/** A healthy row says nothing in the meta column. */
export const Healthy: Story = {
  args: { status: "up", label: "ledger-writer" },
};

/** Long labels truncate; the full text is in the tooltip. */
export const Truncated: Story = {
  args: {
    status: "down",
    label: "A very long recent change title that cannot fit on one line",
    title: "A very long recent change title that cannot fit on one line",
    meta: "12m",
  },
};

/** A row without a status keeps its glyph slot so labels line up. */
export const NoStatus: Story = {
  args: { label: "GitOps sync · v2.14.0 deployed", meta: "5h" },
};
