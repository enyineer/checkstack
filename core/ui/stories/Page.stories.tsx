import type { Meta, StoryObj } from "@storybook/react";
import { Activity } from "lucide-react";
import { Button } from "../src/components/Button";
import { Page, PageContent, PageHeader } from "../src/components/Page";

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
        icon={Activity}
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
        icon={Activity}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm">Add</Button>
            <Button variant="outline" size="sm">Settings</Button>
            <Button variant="outline" size="sm">Last 6 hours</Button>
            <Button variant="outline" size="sm">Refresh</Button>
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
