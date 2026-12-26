import { describe, expect, it } from "bun:test";
import {
  DEFAULT_TEAM_CHANNEL_SCHEDULE,
  type TeamChannel,
} from "@checkstack/notification-common";
import {
  codeResultMessage,
  confirmFailureMessage,
  describePending,
  describeTeamSchedule,
  editPatch,
  mergePickedAddress,
  teamChannelStatus,
  toEditDraft,
  scheduleProblem,
  validateEditDraft,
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
  schedule: DEFAULT_TEAM_CHANNEL_SCHEDULE,
  pendingCount: 0,
  address: {},
  storedAddressSecretFields: [],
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
    expect(teamChannelStatus(channel()).kind).toBe("on");
  });

  it("says whether it works, and is green or red only when a delivery says so", () => {
    const shown = (overrides: Partial<TeamChannel>) => {
      const { label, status } = teamChannelStatus(channel(overrides));
      return `${label}/${status}`;
    };
    expect(shown({ lastDeliveredAt: new Date(0) })).toBe("Working/up");
    expect(shown({})).toBe("On/neutral");
    // Nothing failed, so it is not red.
    expect(shown({ verified: false })).toBe("Waiting for code/degraded");
    expect(shown({ lastError: "404" })).toBe("Not working/down");
    expect(shown({ enabled: false })).toBe("Off/neutral");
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

describe("team channel schedule text", () => {
  it("describes instant, digests and quiet hours", () => {
    expect(describeTeamSchedule(DEFAULT_TEAM_CHANNEL_SCHEDULE)).toBe("Instant");
    expect(
      describeTeamSchedule({ ...DEFAULT_TEAM_CHANNEL_SCHEDULE, mode: "daily", dailyAt: "08:30" }),
    ).toBe("Daily digest at 8:30 AM");
    expect(
      describeTeamSchedule({
        ...DEFAULT_TEAM_CHANNEL_SCHEDULE,
        mode: "hourly",
        quietHours: { ...DEFAULT_TEAM_CHANNEL_SCHEDULE.quietHours, enabled: true },
      }),
    ).toBe("Hourly digest, quiet 10:00 PM to 7:00 AM (UTC), critical alerts always");
  });
  it("counts held alerts", () => {
    expect(describePending(0)).toBeUndefined();
    expect(describePending(1)).toBe("1 alert held for the next digest");
    expect(describePending(4)).toBe("4 alerts held for the next digest");
  });
});

describe("team channel edit", () => {
  it("a picked destination fills its fields and keeps the typed ones", () => {
    expect(
      mergePickedAddress({
        current: { webhookUrl: "https://hooks.slack.com/x", channelId: "C1" },
        picked: { channelId: "C2" },
      }),
    ).toEqual({ webhookUrl: "https://hooks.slack.com/x", channelId: "C2" });
  });

  it("an unchanged draft saves nothing; a rename sends only the name", () => {
    const current = channel({ address: { channelId: "C1" } });
    const draft = toEditDraft(current);
    expect(editPatch({ channel: current, draft })).toBeUndefined();
    expect(editPatch({ channel: current, draft: { ...draft, name: " #new " } })).toEqual({
      id: "c1",
      name: "#new",
    });
  });

  it("turning a channel off or on is sent as enabled", () => {
    const current = channel();
    const draft = toEditDraft(current);
    expect(editPatch({ channel: current, draft: { ...draft, enabled: false } })).toEqual({
      id: "c1",
      enabled: false,
    });
  });

  it("a touched address and a changed schedule are sent", () => {
    const current = channel();
    const draft = toEditDraft(current);
    const schedule = { ...draft.schedule, mode: "hourly" as const };
    expect(
      editPatch({
        channel: current,
        draft: { ...draft, address: { url: "" }, addressTouched: true, schedule },
      }),
    ).toEqual({ id: "c1", address: { url: "" }, schedule });
  });

  it("validates the name and the quiet window", () => {
    const draft = toEditDraft(channel());
    expect(validateEditDraft(draft)).toBeUndefined();
    expect(validateEditDraft({ ...draft, name: " " })).toBe("Enter a name.");
    expect(
      validateEditDraft({
        ...draft,
        schedule: {
          ...draft.schedule,
          quietHours: { ...draft.schedule.quietHours, enabled: true, start: "10:00", end: "10:00" },
        },
      }),
    ).toMatch(/different start and end/);
  });
});

describe("schedule problem", () => {
  it("only flags quiet hours that start and end together", () => {
    expect(scheduleProblem({ schedule: DEFAULT_TEAM_CHANNEL_SCHEDULE })).toBeUndefined();
    expect(
      scheduleProblem({
        schedule: {
          ...DEFAULT_TEAM_CHANNEL_SCHEDULE,
          quietHours: { ...DEFAULT_TEAM_CHANNEL_SCHEDULE.quietHours, enabled: true, end: "22:00" },
        },
      }),
    ).toMatch(/different start and end/);
  });
});
