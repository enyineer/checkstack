import { describe, expect, test } from "bun:test";
import { createNotificationSubscriberMailer } from "./subscriber-mailer";

type Answer = {
  deliveredCount: number;
  results: Array<{ strategyId: string; success: boolean; error?: string }>;
};

const sendWith = (answer: Answer) =>
  createNotificationSubscriberMailer({
    rpcClient: { forPlugin: () => ({ sendRawEmail: async () => answer }) as never },
  }).sendRaw({ to: "a@x.com", subject: "s", body: "b", unsubscribeUrl: "https://x" });

describe("the subscriber mailer", () => {
  test("is done when one channel took the mail", async () => {
    await sendWith({
      deliveredCount: 1,
      results: [
        { strategyId: "smtp", success: true },
        { strategyId: "other", success: false, error: "off" },
      ],
    });
  });

  test("fails when the mail server refused it", async () => {
    await expect(
      sendWith({
        deliveredCount: 0,
        results: [{ strategyId: "smtp", success: false, error: "connect timeout" }],
      }),
    ).rejects.toThrow("smtp: connect timeout");
  });

  test("fails when no email channel is enabled", async () => {
    await expect(sendWith({ deliveredCount: 0, results: [] })).rejects.toThrow(
      "no email channel is enabled",
    );
  });
});
