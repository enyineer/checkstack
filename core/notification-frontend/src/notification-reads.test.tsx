import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  guestPersona,
  mockApi,
  provideApi,
  renderPlugin,
} from "@checkstack/test-utils-frontend";
import { authApiRef, defaultAuthApi } from "@checkstack/auth-frontend/api";
import { NotificationApi } from "@checkstack/notification-common";
import { NotificationBell } from "./components/NotificationBell";
import { FollowingSection } from "./components/FollowingSection";
import { TeamChannelsSection } from "./components/team/TeamChannelsSection";

/**
 * No false all-clear: a failed notification read is shown as an error, never
 * as "You do not follow anything yet" / "0 unread" / "This team has no
 * channels yet", and a caller who may not call the procedure gets nothing and
 * no call.
 */

afterEach(() => cleanup());

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const backendDown = async (): Promise<never> => {
  throw new Error("backend down");
};

const signedIn = provideApi(authApiRef, {
  ...defaultAuthApi,
  useSession: () => ({
    isPending: false,
    data: {
      session: {
        id: "s1",
        userId: "u1",
        token: "t",
        expiresAt: new Date("2030-01-01T00:00:00Z"),
      },
      user: { id: "u1", email: "u1@example.com", name: "U1" },
    },
  }),
});

const signedOut = provideApi(authApiRef, {
  ...defaultAuthApi,
  useSession: () => ({ isPending: false }),
});

const notificationCalls = ({
  calls,
  procedure,
}: {
  calls: { pluginId: string; procedure: string }[];
  procedure: string;
}) =>
  calls.filter(
    (call) => call.pluginId === NotificationApi.pluginId && call.procedure === procedure,
  ).length;

describe("NotificationBell", () => {
  it("shows a failed unread count as unavailable, never as no unread", async () => {
    const view = await renderPlugin({
      ui: <NotificationBell />,
      overrides: [signedIn],
      apis: [mockApi(NotificationApi, { getUnreadCount: backendDown })],
    });
    expect(
      await view.findByLabelText("Notifications, unread count unavailable"),
    ).toBeTruthy();
  });

  it("shows the unread count when it is ready", async () => {
    const view = await renderPlugin({
      ui: <NotificationBell />,
      overrides: [signedIn],
      apis: [mockApi(NotificationApi, { getUnreadCount: async () => ({ count: 3 }) })],
    });
    expect(await view.findByLabelText("Notifications, 3 unread")).toBeTruthy();
  });

  it("renders no bell and never calls for a signed-out caller", async () => {
    const view = await renderPlugin({
      ui: <NotificationBell />,
      as: guestPersona(),
      overrides: [signedOut],
      apis: [mockApi(NotificationApi, { getUnreadCount: async () => ({ count: 0 }) })],
    });
    await settle();
    expect(view.queryByRole("button")).toBeNull();
    expect(notificationCalls({ calls: view.calls, procedure: "getUnreadCount" })).toBe(0);
  });
});

describe("FollowingSection", () => {
  it("shows a failed follows read as an error, not 'You do not follow anything yet'", async () => {
    const view = await renderPlugin({
      ui: <FollowingSection />,
      overrides: [signedIn],
      apis: [
        mockApi(NotificationApi, {
          listMyFollows: backendDown,
          listAlertTypes: async () => [],
          getFollowStates: async () => [],
        }),
      ],
    });
    expect(await view.findByText("Could not load what you follow.")).toBeTruthy();
    expect(view.queryByText(/You do not follow anything yet/)).toBeNull();
  });

  it("says you follow nothing for a ready empty list", async () => {
    const view = await renderPlugin({
      ui: <FollowingSection />,
      overrides: [signedIn],
      apis: [
        mockApi(NotificationApi, {
          listMyFollows: async () => [],
          listAlertTypes: async () => [],
          getFollowStates: async () => [],
        }),
      ],
    });
    expect(await view.findByText(/You do not follow anything yet/)).toBeTruthy();
  });
});

describe("TeamChannelsSection", () => {
  it("shows a failed channel list as an error, not 'no channels yet'", async () => {
    const view = await renderPlugin({
      ui: <TeamChannelsSection teamId="t1" teamName="Ops" canManageThisTeam={false} />,
      overrides: [signedIn],
      apis: [
        mockApi(NotificationApi, {
          getTeamChannelAccess: async () => ({ canView: true, canManage: false }),
          listTeamChannels: backendDown,
          listTeamFollows: async () => [],
        }),
      ],
    });
    expect(await view.findByText("Could not load the team's channels.")).toBeTruthy();
    expect(view.queryByText(/This team has no channels yet/)).toBeNull();
  });

  it("renders nothing and never calls for a signed-out caller", async () => {
    const view = await renderPlugin({
      ui: <TeamChannelsSection teamId="t1" teamName="Ops" canManageThisTeam={false} />,
      as: guestPersona(),
      overrides: [signedOut],
      apis: [
        mockApi(NotificationApi, {
          getTeamChannelAccess: async () => ({ canView: true, canManage: true }),
        }),
      ],
    });
    await settle();
    expect(view.container.textContent).toBe("");
    expect(
      notificationCalls({ calls: view.calls, procedure: "getTeamChannelAccess" }),
    ).toBe(0);
  });
});
