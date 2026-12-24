import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, mockApi, renderPlugin } from "@checkstack/test-utils-frontend";
import { setTimeZonePreference } from "@checkstack/ui";
import { NotificationApi, type NotificationThread } from "@checkstack/notification-common";
import { NotificationsPage } from "./NotificationsPage";

afterEach(() => {
  setTimeZonePreference({ preference: "local" });
  cleanup();
});

const maintenance = {
  id: "11111111-1111-4111-8111-111111111111",
  userId: "u1",
  title: "Maintenance scheduled",
  body: 'Maintenance **"Rolling config change"** has been scheduled.',
  importance: "info" as const,
  isRead: false,
  details: {
    times: [
      { label: "When", start: "2020-12-22T13:00:00.000Z", end: "2020-12-22T14:00:00.000Z" },
    ],
  },
  createdAt: new Date(),
};

const thread: NotificationThread = {
  key: maintenance.id,
  representative: maintenance,
  count: 1,
  unreadCount: 1,
  notifications: [maintenance],
};

type Threads = { items: NotificationThread[]; total: number; limit: number; offset: number };

const page = (items: NotificationThread[]): Threads => ({
  items,
  total: items.length,
  limit: 20,
  offset: 0,
});

const open = (getNotificationThreads: () => Promise<Threads>) =>
  renderPlugin({
    ui: <NotificationsPage />,
    apis: [mockApi(NotificationApi, { getNotificationThreads })],
  });

const markAllDisabled = (view: Awaited<ReturnType<typeof open>>) =>
  view.getByRole("button", { name: "Mark all read" }).hasAttribute("disabled");

describe("the times of a notification", () => {
  it("are in the reader's time zone, never in UTC text from the server", async () => {
    setTimeZonePreference({ preference: "Europe/Berlin" });
    const berlin = await open(async () => page([thread]));
    expect(await berlin.findByText(/2:00\sPM to 3:00\sPM/)).toBeTruthy();
    expect(berlin.container.textContent).not.toContain("UTC");
    cleanup();

    setTimeZonePreference({ preference: "America/New_York" });
    const newYork = await open(async () => page([thread]));
    expect(await newYork.findByText(/8:00\sAM to 9:00\sAM/)).toBeTruthy();
  });
});

describe("the count and 'Mark all read'", () => {
  it("say nothing and do nothing while the inbox loads", async () => {
    const view = await open(() => new Promise<Threads>(() => {}));
    expect(markAllDisabled(view)).toBe(true);
    expect(view.queryByText(/^notifications/)).toBeNull();
  });

  it("say nothing and do nothing after an error", async () => {
    const view = await open(async () => {
      throw new Error("backend down");
    });
    expect(await view.findByText("Could not load the notifications.")).toBeTruthy();
    expect(markAllDisabled(view)).toBe(true);
    expect(view.queryByText(/^notifications/)).toBeNull();
  });

  it("say it once when there is nothing", async () => {
    const view = await open(async () => page([]));
    expect(await view.findAllByText(/No notifications yet/)).toHaveLength(1);
    expect(view.getByText("New alerts from the systems you follow appear here.")).toBeTruthy();
    expect(view.queryByRole("button", { name: "Mark all read" })).toBeNull();
  });

  it("work once something unread is known", async () => {
    const view = await open(async () => page([thread]));
    expect(await view.findByText("notifications, 1 unread")).toBeTruthy();
    expect(markAllDisabled(view)).toBe(false);
  });
});
