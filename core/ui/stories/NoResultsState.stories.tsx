import type { Meta, StoryObj } from "@storybook/react";
import { NoResultsState } from "../src/components/NoResultsState";

const meta: Meta<typeof NoResultsState> = {
  title: "Components/Feedback/NoResultsState",
  component: NoResultsState,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof NoResultsState>;

export const Default: Story = { args: { resource: "systems", onClear: () => {} } };

/** Something besides the filters hides rows. */
export const WithHint: Story = {
  args: { resource: "incidents", hint: "Resolved incidents are hidden.", onClear: () => {} },
};

/** The rows are narrowed by something this list cannot clear. */
export const NothingToClear: Story = { args: { resource: "runs" } };
