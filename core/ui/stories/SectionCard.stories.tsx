import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react";
import { ArrowDown, ArrowUp, PinOff } from "lucide-react";
import { Badge } from "../src/components/Badge";
import {
  SectionCard,
  SectionCardAction,
  SectionCardBlock,
  SectionCardIconButton,
  SectionCardList,
  SectionCardMessage,
  SectionCardRow,
  SectionCardSkeleton,
  SectionCardSkeletonRows,
  SectionCardSubheading,
  SectionFooterRow,
  ShowMoreRow,
} from "../src/components/SectionCard";
import { LightAndDarkPanes } from "./support/ThemePane";

const meta: Meta<typeof SectionCard> = {
  title: "Components/Layout/SectionCard",
  component: SectionCard,
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "The shared frame of every Home section: one header (title, badge, meta, ONE action), one row, one action style, one empty/error line, one skeleton and one collapsed form. Plugins that contribute a `HomeSectionSlot` filler render through it.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof SectionCard>;

const Rows = () => (
  <SectionCardList>
    <SectionCardRow
      to="/systems/payments"
      status="down"
      title="Payments API"
      secondary="Port closed"
      trailing="2m"
    />
    <SectionCardRow
      to="/systems/checkout"
      status="degraded"
      title="Checkout web with a very long name that has to truncate on a phone"
      secondary="Major incident"
      trailing="14m"
    />
    <SectionCardRow status="up" title="Search index" trailing="healthy" />
  </SectionCardList>
);

export const WithRows: Story = {
  render: () => (
    <div className="max-w-2xl">
      <SectionCard
        title="Platform problems"
        badge={<Badge variant="secondary">3</Badge>}
        meta="Not tied to a system"
        action={<SectionCardAction to="/problems">View all</SectionCardAction>}
      >
        <Rows />
      </SectionCard>
    </div>
  ),
};

export const SubheadingsAndMessages: Story = {
  render: () => (
    <div className="max-w-2xl">
      <SectionCard title="Reliability" meta="SLOs now, recurring problems over 7d">
        <SectionCardBlock heading="SLOs by error budget left">
          <SectionCardList>
            <SectionCardRow to="/slos/1" title="Payments API" trailing="98%" />
            <SectionCardRow to="/slos/2" title="Checkout web" trailing="61%" />
          </SectionCardList>
        </SectionCardBlock>
        <SectionCardBlock heading="Recurring" count={0}>
          <SectionCardMessage
            action={<SectionCardAction to="/problems">All problems</SectionCardAction>}
          >
            Nothing keeps coming back.
          </SectionCardMessage>
        </SectionCardBlock>
        <SectionCardBlock heading="Next maintenance">
          <SectionCardMessage
            kind="error"
            action={<SectionCardAction onClick={() => {}}>Retry</SectionCardAction>}
          >
            Couldn&apos;t load maintenance
          </SectionCardMessage>
        </SectionCardBlock>
      </SectionCard>
    </div>
  ),
};

export const RowActionsAndFooter: Story = {
  render: () => (
    <div className="max-w-2xl">
      <SectionCard
        title="Your dashboards"
        meta="Pinned for everyone by your admins"
        action={<SectionCardAction onClick={() => {}}>Pin for everyone…</SectionCardAction>}
        footer={
          <>
            <SectionCardAction onClick={() => {}}>Reset to the default</SectionCardAction>
            <SectionCardAction onClick={() => {}}>Add another dashboard</SectionCardAction>
          </>
        }
      >
        <SectionCardList>
          <SectionCardRow
            to="/dashboards/ops"
            title="Operations"
            actions={
              <>
                <SectionCardIconButton label="Move Operations up" icon={<ArrowUp />} disabled />
                <SectionCardIconButton label="Move Operations down" icon={<ArrowDown />} />
                <SectionCardIconButton label="Unpin Operations" icon={<PinOff />} />
              </>
            }
          />
        </SectionCardList>
      </SectionCard>
    </div>
  ),
};

export const GroupVariant: Story = {
  render: () => (
    <div className="max-w-2xl">
      <SectionCard title="Your dashboards" variant="group" action={<SectionCardAction to="/dashboards">Open</SectionCardAction>}>
        <SectionCard title="Operations" headingLevel={3}>
          <SectionCardMessage>A widget brings its own frame.</SectionCardMessage>
        </SectionCard>
      </SectionCard>
    </div>
  ),
};

export const WrapsOnAPhone: Story = {
  globals: { viewport: { value: "phone" } },
  render: () => (
    <div className="w-full max-w-[358px]">
      <SectionCard
        title="Your dashboards"
        meta="Pinned for everyone by your admins"
        action={<SectionCardAction onClick={() => {}}>Pin for everyone…</SectionCardAction>}
      >
        <Rows />
      </SectionCard>
    </div>
  ),
};

export const Loading: Story = {
  render: () => (
    <div className="max-w-2xl">
      <SectionCardSkeleton title="Reliability" rows={3} />
    </div>
  ),
};

export const Collapsible: Story = {
  render: () => (
    <div className="max-w-2xl space-y-4">
      <SectionCard
        title="Reliability"
        collapsible
        defaultCollapsed
        summary="1 SLO at risk"
        action={<SectionCardAction onClick={() => {}}>Create SLO</SectionCardAction>}
      >
        <SectionCardList>
          <SectionCardRow title="API" trailing="62% left" />
        </SectionCardList>
      </SectionCard>
      <SectionCard title="Changed" collapsible summary="1 new" meta="since your last visit">
        <SectionCardList>
          <SectionCardRow title="Checkout slow" trailing="3h" />
        </SectionCardList>
      </SectionCard>
    </div>
  ),
};

export const FooterRowAlone: Story = {
  render: () => (
    <div className="max-w-2xl">
      <SectionFooterRow>
        <SectionCardAction onClick={() => {}}>Customize home</SectionCardAction>
      </SectionFooterRow>
    </div>
  ),
};

/** Both themes side by side (the toolbar switches the whole canvas too). */
export const LightAndDark: Story = {
  render: () => (
    <LightAndDarkPanes className="space-y-3">
      <SectionCard
        title="Needs attention"
        badge={<Badge variant="secondary">3</Badge>}
        action={<SectionCardAction onClick={() => {}}>Keyboard shortcuts</SectionCardAction>}
      >
        <Rows />
      </SectionCard>
      <SectionCard title="Coverage gaps">
        <SectionCardMessage>Every system has an owner.</SectionCardMessage>
      </SectionCard>
      <SectionCard title="Changed" collapsible defaultCollapsed summary="1 new">
        <SectionCardList>
          <SectionCardRow title="Checkout slow" />
        </SectionCardList>
      </SectionCard>
    </LightAndDarkPanes>
  ),
};

export const SubheadingAndSkeletonRows: Story = {
  render: () => (
    <div className="max-w-2xl">
      <SectionCard title="Changed" meta="since your last visit">
        <div>
          <SectionCardSubheading count={2}>New</SectionCardSubheading>
          <SectionCardSkeletonRows rows={2} ariaLabel="Loading changes" />
        </div>
      </SectionCard>
    </div>
  ),
};

/** Without a frame while open, with the frame of every other card while folded. */
export const FoldedGroup: Story = {
  render: () => (
    <div className="max-w-2xl space-y-4">
      <SectionCard title="Your dashboards" variant="group" collapsible defaultCollapsed summary="2 pinned">
        <p className="text-sm text-muted-foreground">Dashboards</p>
      </SectionCard>
      <SectionCard title="Reliability" collapsible defaultCollapsed summary="1 SLO at risk">
        <SectionCardMessage>All fine.</SectionCardMessage>
      </SectionCard>
    </div>
  ),
};

const Unfolding = () => {
  const [open, setOpen] = useState(false);
  return (
    <SectionCard title="Changed">
      <SectionCardList>
        <SectionCardRow title="Checkout slow" />
        {open && <SectionCardRow title="Payments down" />}
        {open && <SectionCardRow title="Search index late" />}
      </SectionCardList>
      <ShowMoreRow hidden={2} expanded={open} onToggle={() => setOpen(!open)} />
    </SectionCard>
  );
};

/** The last row of a list that is cut short: it unfolds the rest, or leads to the full list. */
export const ShowMore: Story = {
  render: () => (
    <div className="max-w-2xl space-y-4">
      <Unfolding />
      <SectionCard title="Problems of the platform">
        <SectionCardList>
          <SectionCardRow title="GitOps sync failed" status="down" />
        </SectionCardList>
        <ShowMoreRow hidden={12} to="/problems" />
      </SectionCard>
    </div>
  ),
};
