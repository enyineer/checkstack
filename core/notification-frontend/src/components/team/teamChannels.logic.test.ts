import { describe, expect, it } from "bun:test";
import type { TeamChannel } from "@checkstack/notification-common";
import {
  codeResultMessage,
  confirmFailureMessage,
  teamChannelStatus,
} from "./teamChannels.logic";

const channel = (overrides: Partial<TeamChannel> = {}): TeamChannel => ({
  id: "c1",
  teamId: "t1",
  strategyQualifiedId: "notification-slack.slack",
  strategyDisplayName: "Slack",
  name: "#payments-alerts",
  destination: "Slack channel C1",
  enabled: true,
  verified: true,
  createdAt: new Date(0),
  strategyAvailable: true,
  ...overrides,
});

describe("teamChannelStatus", () => {
  it("puts an unavailable strategy first", () => {
    expect(teamChannelStatus(channel({ strategyAvailable: false, verified: false })).kind).toBe(
      "unavailable",
    );
  });

  it("waits for the code before anything else", () => {
    expect(teamChannelStatus(channel({ verified: false, enabled: false })).kind).toBe(
      "unverified",
    );
  });

  it("reports off, failing and active", () => {
    expect(teamChannelStatus(channel({ enabled: false })).kind).toBe("off");
    const failing = teamChannelStatus(channel({ lastError: "404" }));
    expect(failing.kind).toBe("failing");
    expect(failing.hint).toContain("404");
    expect(teamChannelStatus(channel()).kind).toBe("active");
  });
});

describe("code messages", () => {
  it("explains each send outcome", () => {
    expect(
      codeResultMessage({ status: "sent", challengeId: "x", expiresAt: new Date() }).ok,
    ).toBe(true);
    expect(codeResultMessage({ status: "rate-limited", retryAfterMs: 1500 }).message).toContain(
      "2 s",
    );
    expect(codeResultMessage({ status: "failed", error: "boom" })).toEqual({
      ok: false,
      message: "The code could not be delivered: boom",
    });
  });

  it("explains each rejection", () => {
    expect(confirmFailureMessage({ ok: false, reason: "wrong", attemptsLeft: 2 })).toContain(
      "2 attempts left",
    );
    expect(confirmFailureMessage({ ok: false, reason: "expired" })).toContain("expired");
    expect(confirmFailureMessage({ ok: false, reason: "locked" })).toContain("Too many");
    expect(confirmFailureMessage({ ok: false, reason: "not-found" })).toContain("Send a new one");
  });
});
