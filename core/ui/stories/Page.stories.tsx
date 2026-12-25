import type { Meta, StoryObj } from "@storybook/react";
import { Button } from "../src/components/Button";
import { Page, PageContent, PageHeader } from "../src/components/Page";
import { RowActionMenu } from "../src/components/RowActions";

const meta: Meta = {
  title: "Components/Layout/Page",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <Page className="h-[60vh]">
      <PageHeader
        title="Health"
        subtitle="Live system signals across all environments."
        actions={<Button>New check</Button>}
      />
      <PageContent>
        <p className="text-sm text-muted-foreground">
          Page content scrolls independently of the header.
        </p>
      </PageContent>
    </Page>
  ),
};

/** Only a "...": it stays beside the title, also on a phone. */
export const MenuOnly: Story = {
  render: () => (
    <Page className="h-[60vh]">
      <PageHeader
        title="Acme status"
        subtitle="Published Dec 24, 2:02 PM"
        moreActions={<RowActionMenu items={[{ kind: "delete", onClick: () => {} }]} />}
      />
      <PageContent>
        <p className="text-sm text-muted-foreground">Page content.</p>
      </PageContent>
    </Page>
  ),
};

/**
 * A long title next to a wide toolbar: from md the actions move to their own
 * line instead of squeezing the title, and on a phone the buttons wrap.
 * Resize the canvas to check both.
 */
export const WideToolbar: Story = {
  render: () => (
    <Page className="h-[60vh]">
      <PageHeader
        title="AI-built: Payments API"
        subtitle="Dashboard for Payments API"
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm">Add</Button>
            <Button variant="secondary" size="sm">Settings</Button>
            <Button variant="secondary" size="sm">Last 6 hours</Button>
            <Button variant="secondary" size="sm">Refresh</Button>
            <Button variant="ghost" size="sm">Discard</Button>
            <Button size="sm">Save</Button>
          </div>
        }
      />
      <PageContent>
        <p className="text-sm text-muted-foreground">Page content.</p>
      </PageContent>
    </Page>
  ),
};
