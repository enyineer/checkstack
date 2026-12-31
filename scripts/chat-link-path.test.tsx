import "../core/test-utils-frontend/src/setup";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import { AuthApi, authRoutes } from "../core/auth-common/src/index";
import { safeReturnPath } from "../core/auth-frontend/src/components/return-to.logic";
import { hostPluginRegistry } from "../core/frontend-api/src/host";
import { buildLinkUrl } from "../core/notification-backend/src/interactions-handler";
import { NotificationApi } from "../core/notification-common/src/index";
import { notificationPlugin } from "../core/notification-frontend/src/index";
import { openNotificationSettings } from "../core/notification-frontend/src/pages/open-settings.test-utils";
import { SettingsShell } from "../core/settings-frontend/src/index";
import {
  act,
  cleanup,
  fireEvent,
  guestPersona,
  mockApi,
  waitFor,
} from "../core/test-utils-frontend/src/index";

/**
 * LATE-3: a person clicks "Acknowledge" in a chat app, opens the link the
 * reply carries and must end up at the code field. The address is the one the
 * server really sends, the page is the real one inside the real settings
 * shell, so neither side can move away from the other.
 */

const REQUEST_ID = "6f1f0c52-8b0f-4c1e-9a52-1f0b8f6f7a11";
const CLICKER = "notification-slack.slack:U-SLACK-1";

beforeAll(() => hostPluginRegistry.register(notificationPlugin));
afterAll(() => hostPluginRegistry.unregister("notification"));
afterEach(() => cleanup());

function pathOf(url: string): string {
  const { pathname, search } = new URL(url);
  return `${pathname}${search}`;
}

const notificationApi = () =>
  mockApi(NotificationApi, {
    getChatLinkRequest: async () => ({
      status: "pending" as const,
      id: REQUEST_ID,
      strategyId: "notification-slack.slack",
      channelName: "Slack",
      externalUserId: "U-SLACK-1",
      displayName: "Ada",
      expiresAt: new Date(Date.now() + 600_000),
      attemptsLeft: 5,
    }),
    confirmChatLink: async () => ({ status: "linked" as const, channelName: "Slack" }),
    listMyChatAccounts: async () => [],
    getUserDeliveryChannels: async () => [],
    getMyChannelIdentities: async () => [],
  });

const open = ({ path, guest = false }: { path: string; guest?: boolean }) =>
  openNotificationSettings({
    path,
    shell: SettingsShell,
    ...(guest ? { as: guestPersona() } : {}),
    apis: [notificationApi(), mockApi(AuthApi, {
        getMyAccessRules: async () => ({
          accessRules: [],
          isInAnyTeam: false,
          managesAnyTeam: false,
        }),
        myAccessibleTypes: async () => ({ types: [] }),
      })],
  });

const sent = buildLinkUrl({ baseUrl: "https://cs.example.com", challengeId: REQUEST_ID });

describe("the link a chat button answers with", () => {
  it("opens the code field, and the code links the account", async () => {
    const view = await open({ path: pathOf(sent) });
    const code = await view.findByLabelText("Code");
    act(() => {
      code.focus();
      fireEvent.focusIn(code);
    });
    fireEvent.change(code, { target: { value: "123 456" } });
    fireEvent.keyUp(code);
    fireEvent.click(view.getByRole("button", { name: "Link this account" }));
    await waitFor(() => expect(view.queryByLabelText("Code")).toBeNull());
    expect(view.calls.find((call) => call.procedure === "confirmChatLink")?.input).toEqual({
      id: REQUEST_ID,
      code: "123 456",
    });
    // The person stays where the new account is listed.
    expect(view.getByRole("heading", { name: "Linked chat accounts" })).toBeTruthy();
  });

  it("asks who you are when it comes from a team channel", async () => {
    const url = buildLinkUrl({
      baseUrl: "https://cs.example.com",
      challengeId: REQUEST_ID,
      clicker: CLICKER,
    });
    const view = await open({ path: pathOf(url) });
    expect(await view.findByText("Is this your chat account?")).toBeTruthy();
    expect(view.calls.find((call) => call.procedure === "getChatLinkRequest")?.input).toEqual({
      id: REQUEST_ID,
      clicker: CLICKER,
    });
  });

  it("still works from messages that carry the old address", async () => {
    const view = await open({
      path: `/settings/notifications?linkChannel=${REQUEST_ID}&linkClicker=${encodeURIComponent(CLICKER)}`,
    });
    expect(await view.findByText("Is this your chat account?")).toBeTruthy();
    expect(view.address()).toStartWith("/settings/notifications/chat-accounts?");
  });

  it("survives signing in: the login page sends the person back to the full link", async () => {
    const view = await open({ path: pathOf(sent), guest: true });
    await waitFor(() =>
      expect(view.address()).toStartWith(authRoutes.routes.login.fullPath),
    );
    const { search } = new URL(view.address(), "http://x.invalid");
    expect(safeReturnPath({ search })).toBe(pathOf(sent));
  });
});
