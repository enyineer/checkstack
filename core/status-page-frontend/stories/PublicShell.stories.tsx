import type { Meta, StoryObj } from "@storybook/react";
import type { OverallStatus } from "@checkstack/status-page-common";
import {
  PublicMessage,
  PublicShell,
  PublicSkeleton,
  PublicUnavailable,
} from "../src/public-kit/PublicShell";
import { PublicStatusPill } from "../src/public-kit/public-status";
import { Section } from "../src/public-kit/Section";

/**
 * The frame of everything a visitor can open without signing in, in every state
 * a public status page can be in. Each state is also drawn at 320 px, the
 * narrowest phone.
 */
const meta: Meta<typeof PublicShell> = {
  title: "Status page/PublicShell",
  component: PublicShell,
  tags: ["autodocs"],
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj<typeof PublicShell>;

const identity = { title: "Acme status", theme: { mode: "auto" as const } };

const STATUSES: OverallStatus[] = [
  "operational",
  "degraded",
  "partial_outage",
  "major_outage",
  "maintenance",
  "unknown",
];

const StatusList = () => (
  <Section label="Systems">
    <ul className="space-y-3">
      {STATUSES.map((status) => (
        <li key={status}>
          <PublicStatusPill status={status} />
        </li>
      ))}
    </ul>
  </Section>
);

/** The same screen in a 320 px wide column. */
const phone: Story["decorators"] = [
  (Story) => (
    <div className="w-full max-w-80 overflow-hidden border-r border-border">
      <Story />
    </div>
  ),
];

/** Every public status has its own sign and word. */
export const Statuses: Story = {
  args: { identity, children: <StatusList /> },
};
export const StatusesPhone: Story = { ...Statuses, name: "Statuses (320)", decorators: phone };

/** The owner's color, readable in both themes. (Storybook sets the theme itself, so no fixed one here.) */
export const Branded: Story = {
  args: {
    identity: {
      title: "A company with a very long name and an international status page",
      theme: { mode: "auto", brandColorHsl: "262 83% 58%" },
    },
    meta: <p className="text-xs text-muted-foreground">Updated just now.</p>,
    children: <StatusList />,
  },
};
export const BrandedPhone: Story = { ...Branded, name: "Branded (320)", decorators: phone };

export const Loading: Story = { args: { children: <PublicSkeleton kind="page" /> } };
export const LoadingPhone: Story = { ...Loading, name: "Loading (320)", decorators: phone };

/** A read that failed: neither "not found" nor an all-clear. */
export const Unavailable: Story = {
  args: { children: <PublicUnavailable onRetry={() => {}} /> },
};
export const UnavailablePhone: Story = {
  ...Unavailable,
  name: "Unavailable (320)",
  decorators: phone,
};

export const NotFound: Story = {
  args: {
    children: (
      <PublicMessage title="Status page not found">
        This status page does not exist or is not published.
      </PublicMessage>
    ),
  },
};
export const NotFoundPhone: Story = { ...NotFound, name: "Not found (320)", decorators: phone };
