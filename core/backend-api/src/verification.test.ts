import { describe, expect, it } from "bun:test";
import {
  VerificationIssueInputSchema,
  buildVerificationMessage,
  formatVerificationCode,
  normalizeVerificationCode,
} from "./verification";

describe("verification helpers", () => {
  it("names the requester with their email", () => {
    expect(
      buildVerificationMessage({
        requester: { name: "Jane Doe", email: "jane@acme.com" },
        action: "send Checkstack alerts to this room",
        code: "482913",
        ttlMs: 3_600_000,
      }),
    ).toBe(
      "Jane Doe (jane@acme.com) asked to send Checkstack alerts to this room. Your Checkstack verification code is 482 913. It expires in 1 hour. If this wasn't you, ignore this message.",
    );
  });

  it("does not repeat a name that is the email", () => {
    expect(
      buildVerificationMessage({
        requester: { name: "jane@acme.com", email: "jane@acme.com" },
        action: "x",
        code: "000001",
        ttlMs: 60_000,
      }),
    ).toStartWith("jane@acme.com asked to x. ");
  });

  it("formats and normalizes codes", () => {
    expect(formatVerificationCode({ code: "482913" })).toBe("482 913");
    expect(normalizeVerificationCode({ code: " 482-913 " })).toBe("482913");
    expect(normalizeVerificationCode({ code: "482.913" })).toBe("482913");
  });

  it("validates purposes as <pluginId>.<what>", () => {
    const base = {
      userId: "u",
      subject: "s",
      requester: { name: "n" },
      action: "a",
    };
    expect(
      VerificationIssueInputSchema.safeParse({
        ...base,
        purpose: "notification.chat-link",
      }).success,
    ).toBe(true);
    for (const purpose of ["chat-link", "Notification.x", "a..b", ".x"]) {
      expect(
        VerificationIssueInputSchema.safeParse({ ...base, purpose }).success,
      ).toBe(false);
    }
  });
});
