import type { Meta, StoryObj } from "@storybook/react";
import { Button } from "../src/components/Button";
import { PageBleed } from "../src/components/PageBleed";

const meta: Meta<typeof PageBleed> = {
  title: "Components/Layout/PageBleed",
  component: PageBleed,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof PageBleed>;

/** The frame stands for the shell: it sets the gutter and pads with it. */
const Shell = ({ children }: { children: React.ReactNode }) => (
  <div className="max-w-[320px] space-y-3 border border-border bg-surface px-[var(--page-gutter)] py-3 [--page-gutter:0.75rem]">
    <p className="text-sm text-foreground">Text in the page column.</p>
    {children}
  </div>
);

export const ActionBar: Story = {
  render: () => (
    <Shell>
      <PageBleed className="border-y border-border bg-card py-2">
        <Button size="sm">Assign to me</Button>
      </PageBleed>
    </Shell>
  ),
};
