import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, mockApi, renderPlugin } from "@checkstack/test-utils-frontend";
import { NotificationApi } from "@checkstack/notification-common";
import { NoChannelHint } from "./NoChannelHint";

afterEach(() => cleanup());

const channel = {
  strategyId: "notification-smtp.smtp",
  displayName: "Email",
  contactResolution: { type: "auth-email" as const },
  enabled: true,
  isConfigured: true,
  storedUserSecretFields: [],
  filter: { send: "everything" as const, minImportance: "info" as const, includeRecoveries: true },
  defaultFilter: { send: "everything" as const, minImportance: "info" as const, includeRecoveries: true },
};

describe("NoChannelHint (follow menu)", () => {
  it("says following only reaches the bell when no channel is connected", async () => {
    // Regression (UX critic M18): Follow turned into Following with no hint
    // that nothing would be delivered outside the bell.
    const view = await renderPlugin({
      ui: <NoChannelHint onNavigate={() => {}} />,
      apis: [mockApi(NotificationApi, { getUserDeliveryChannels: async () => [] })],
    });
    expect(await view.findByText(/only see this in the bell/)).toBeTruthy();
    expect(view.getByRole("link", { name: "Connect a channel" })).toBeTruthy();
  });

  it("says so when every connected channel takes on-call alerts only", async () => {
    const view = await renderPlugin({
      ui: <NoChannelHint onNavigate={() => {}} />,
      apis: [
        mockApi(NotificationApi, {
          getUserDeliveryChannels: async () => [
            { ...channel, filter: { ...channel.filter, send: "on-call" as const } },
          ],
        }),
      ],
    });
    expect(await view.findByText(/take on-call alerts only/)).toBeTruthy();
    expect(view.getByRole("link", { name: "Change what they send" })).toBeTruthy();
  });

  it("stays away once a channel is connected", async () => {
    const view = await renderPlugin({
      ui: <NoChannelHint onNavigate={() => {}} />,
      apis: [
        mockApi(NotificationApi, {
          getUserDeliveryChannels: async () => [channel],
        }),
      ],
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(view.queryByText(/only see this in the bell/)).toBeNull();
  });
});
