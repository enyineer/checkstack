import type { Meta, StoryObj } from "@storybook/react";
import { Button } from "../src/components/Button";
import { PageLayout } from "../src/components/PageLayout";

const meta: Meta<typeof PageLayout> = {
  title: "Components/Layout/PageLayout",
  component: PageLayout,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof PageLayout>;

export const Allowed: Story = {
  render: () => (
    <div className="h-[60vh]">
      <PageLayout
        title="Access rules"
        subtitle="Define who can do what."
        allowed
        loading={false}
        createAction={<Button>New rule</Button>}
      >
        <p className="text-sm text-muted-foreground">Rules table…</p>
      </PageLayout>
    </div>
  ),
};

export const Denied: Story = {
  render: () => (
    <div className="h-[60vh]">
      <PageLayout
        title="Access rules"
        subtitle="Define who can do what."
        allowed={false}
        loading={false}
      >
        <p>(Hidden)</p>
      </PageLayout>
    </div>
  ),
};

export const Loading: Story = {
  render: () => (
    <div className="h-[60vh]">
      <PageLayout
        title="Access rules"
        subtitle="Define who can do what."
        loading
      >
        <p>(Hidden while loading)</p>
      </PageLayout>
    </div>
  ),
};

const LONG_NAME = "payments-gateway-production-eu-central-1-primary-reconciler";

const DetailPage = () => (
  <PageLayout
    title={LONG_NAME}
    status="degraded"
    meta="Payments API · since 14:02 · owned by Team Payments"
    createAction={<Button>Resolve</Button>}
    actions={<Button variant="secondary">Follow</Button>}
    moreActions={
      <Button variant="ghost" aria-label="More actions">
        ...
      </Button>
    }
  >
    <p className="text-sm text-muted-foreground">Content</p>
  </PageLayout>
);

/** An object whose states have their own words: the status gives the color, the label the word. */
export const StatusWithOwnWord: Story = {
  render: () => (
    <PageLayout
      title="Database upgrade"
      status={{ kind: "maintenance", label: "In progress" }}
      meta="Payments API, until 16:00"
      createAction={<Button>Complete</Button>}
    >
      <p className="text-sm text-muted-foreground">Content</p>
    </PageLayout>
  ),
};

/** The order of every detail page: name, status, facts, main action, "...". */
export const Detail: Story = { render: () => <DetailPage /> };

/** A 59-character name without a space at 320 px: it breaks, nothing is cut. */
export const DetailPhone: Story = {
  globals: { viewport: { value: "phone" } },
  render: () => (
    <div className="max-w-[320px]">
      <DetailPage />
    </div>
  ),
};

/** On a phone the "..." menu stays beside the buttons, also when they need two rows. */
export const MenuBesideButtonsPhone: Story = {
  globals: { viewport: { value: "phone" } },
  render: () => (
    <div className="w-full max-w-80">
      <PageLayout
        title="checkout-api"
        status="up"
        createAction={<Button>Report incident</Button>}
        actions={<Button variant="secondary">Schedule maintenance</Button>}
        moreActions={
          <Button variant="ghost" size="icon" aria-label="More actions">
            ...
          </Button>
        }
      >
        <p className="text-sm text-muted-foreground">Content</p>
      </PageLayout>
    </div>
  ),
};
