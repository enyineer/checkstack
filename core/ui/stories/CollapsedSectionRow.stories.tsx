import type { Meta, StoryObj } from "@storybook/react";
import { CollapsedSectionRow } from "../src/components/CollapsedSectionRow";

const meta: Meta<typeof CollapsedSectionRow> = {
  title: "Components/Layout/CollapsedSectionRow",
  component: CollapsedSectionRow,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof CollapsedSectionRow>;

export const WithSummary: Story = {
  render: () => (
    <div className="max-w-2xl">
      <CollapsedSectionRow
        title="Reliability"
        summary="1 SLO at risk · 2 recurring problems"
        onExpand={() => {}}
      />
    </div>
  ),
};

export const TitleOnly: Story = {
  render: () => (
    <div className="max-w-2xl">
      <CollapsedSectionRow title="Announcements" onExpand={() => {}} />
    </div>
  ),
};
