import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, mockApi, renderPlugin } from "@checkstack/test-utils-frontend";
import { NotificationApi } from "@checkstack/notification-common";
import { DeliveryAttemptsSection } from "./DeliveryAttemptsPage";

afterEach(() => cleanup());

describe("DeliveryAttemptsSection", () => {
  it("says who should have got what, and why it did not arrive", async () => {
    const view = await renderPlugin({
      ui: <DeliveryAttemptsSection />,
      apis: [
        mockApi(NotificationApi, {
          getDeliveryStrategies: async () => [],
          getDeliveryAttempts: async () => ({
            items: [
              {
                id: "11111111-1111-4111-8111-111111111111",
                notificationId: "22222222-2222-4222-8222-222222222222",
                strategyQualifiedId: "notification-smtp.smtp",
                attemptedAt: new Date(),
                status: "failure" as const,
                errorMessage: "The mail server refused the connection.",
                durationMs: 90,
                recipientName: "Ada Lovelace",
                notificationTitle: "Checkout API is down",
              },
            ],
            total: 1,
            limit: 25,
            offset: 0,
            statusCounts: { success: 0, failure: 1 },
          }),
        }),
      ],
    });
    expect(await view.findByText("Ada Lovelace")).toBeTruthy();
    expect(view.getByText("Checkout API is down")).toBeTruthy();
    expect(view.getByText("The mail server refused the connection.")).toBeTruthy();
    expect(view.getByText("1 delivery")).toBeTruthy();
  });
});
