import type { Meta, StoryObj } from "@storybook/react";
import { NoResultsState } from "../src/components/NoResultsState";

const meta: Meta<typeof NoResultsState> = {
  title: "Components/Feedback/NoResultsState",
  component: NoResultsState,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof NoResultsState>;

export const Default: Story = {
  args: { resource: "systems", onClear: () => {}, active: { search: false, filters: true } },
};

/** The button says what it clears. */
export const OnlyASearch: Story = {
  args: { resource: "systems", onClear: () => {}, active: { search: true, filters: false } },
};

export const SearchAndFilters: Story = {
  args: { resource: "systems", onClear: () => {}, active: { search: true, filters: true } },
};

/** Something besides the filters hides rows. */
export const WithHint: Story = {
  args: { resource: "incidents", hint: "Resolved incidents are hidden.",
    onClear: () => {},
    active: { search: false, filters: true },
  },
};

/** The rows are narrowed by something this list cannot clear. */
export const NothingToClear: Story = { args: { resource: "runs" } };
