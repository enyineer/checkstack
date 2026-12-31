import type { Meta, StoryObj } from "@storybook/react";
import { Skeleton } from "../src/components/Skeleton";

const meta: Meta<typeof Skeleton> = {
  title: "Components/Feedback/Skeleton",
  component: Skeleton,
  tags: ["autodocs"],
  // A skeleton has no words of its own, so each story says what it stands for.
  decorators: [
    (Story, { name }) => (
      <figure className="space-y-3">
        <Story />
        <figcaption className="text-xs text-muted-foreground">{name}: gray blocks where the content will be.</figcaption>
      </figure>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof Skeleton>;

export const Default: Story = {
  args: {
    className: "h-4 w-48",
  },
};

export const TextBlock: Story = {
  render: () => (
    <div className="space-y-2 max-w-md">
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-5/6" />
    </div>
  ),
};

export const ListRow: Story = {
  render: () => (
    <div className="flex items-center gap-3 max-w-md">
      <Skeleton className="h-10 w-10 rounded-full" />
      <div className="flex-1 space-y-2">
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-3 w-1/3" />
      </div>
    </div>
  ),
};

export const CardGrid: Story = {
  render: () => (
    <div className="grid grid-cols-2 gap-3 max-w-xl">
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="rounded-md border border-border bg-card p-4 space-y-3">
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
        </div>
      ))}
    </div>
  ),
};

/** Built-in shape variants (chart / card / row / text) with matched footprints. */
export const Variants: Story = {
  render: () => (
    <div className="max-w-xl space-y-6">
      <Skeleton variant="chart" />
      <div className="flex flex-col gap-[var(--d-gap)]">
        {Array.from({ length: 3 }).map((_, index) => (
          <Skeleton key={index} variant="row" />
        ))}
      </div>
      <Skeleton variant="card" />
      <Skeleton variant="text" className="w-2/3" />
    </div>
  ),
};

export const ChartVariant: Story = {
  args: { variant: "chart" },
  render: (args) => (
    <div className="max-w-xl">
      <Skeleton {...args} />
    </div>
  ),
};

export const TableRowsVariant: Story = {
  render: () => (
    <div className="max-w-xl">
      <div className="flex flex-col gap-[var(--d-gap)]">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} variant="row" />
        ))}
      </div>
    </div>
  ),
};
