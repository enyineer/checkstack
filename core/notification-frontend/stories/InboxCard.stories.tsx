import type { Meta, StoryObj } from "@storybook/react";
import type { NotificationThread } from "@checkstack/notification-common";
import { InboxCard } from "../src/components/InboxCard";

const notification = {
  id: "11111111-1111-4111-8111-111111111111",
  userId: "u1",
  title: "Maintenance scheduled: Rolling configuration change of the payment gateway",
  body: "Checks of **Payment gateway** keep running, but nobody is notified.",
  importance: "info" as const,
  isRead: false,
  details: {
    times: [{ label: "When", start: "2026-12-22T13:00:00.000Z", end: "2026-12-22T14:00:00.000Z" }],
  },
  createdAt: new Date("2026-12-21T09:00:00Z"),
};

const single: NotificationThread = {
  key: notification.id,
  representative: notification,
  count: 1,
  unreadCount: 1,
  notifications: [notification],
};

/** One conversation of the inbox. Its times follow the reader's clock. */
const meta: Meta<typeof InboxCard> = {
  title: "Notifications/Inbox card",
  component: InboxCard,
  parameters: { layout: "padded" },
  args: {
    thread: single,
    expanded: false,
    onToggleExpanded: () => {},
    onMarkRead: () => {},
    onDelete: () => {},
  },
};
export default meta;
type Story = StoryObj<typeof InboxCard>;

export const Unread: Story = {};

export const Read: Story = {
  args: {
    thread: {
      ...single,
      unreadCount: 0,
      representative: { ...notification, isRead: true },
      notifications: [{ ...notification, isRead: true }],
    },
  },
};

/** The narrowest phone: the card stays inside its 320 px. */
export const Phone: Story = {
  decorators: [
    (Story) => (
      <div className="w-full max-w-[320px]">
        <Story />
      </div>
    ),
  ],
};
