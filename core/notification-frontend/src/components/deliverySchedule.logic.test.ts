import { describe, expect, it } from "bun:test";
import type { DeliverySchedule } from "@checkstack/notification-common";
import {
  describeChannelMode,
  describeQuietWindow,
  diffDraft,
  listTimeZones,
  readLinkClicker,
  readLinkRequestId,
  toDraft,
  validateDraft,
} from "./deliverySchedule.logic";

const SLACK = "11111111-1111-4111-8111-111111111111";
const MAIL = "22222222-2222-4222-8222-222222222222";

const saved: DeliverySchedule = {
  quietHours: {
    enabled: true,
    timeZone: "Europe/Berlin",
    start: "22:00",
    end: "07:00",
    criticalBypass: true,
  },
  channels: [
    { strategyId: SLACK, displayName: "Slack", mode: "instant", dailyAt: "08:00", respectQuietHours: true, pendingCount: 0 },
    { strategyId: MAIL, displayName: "Email", mode: "daily", dailyAt: "09:00", respectQuietHours: true, pendingCount: 3 },
  ],
};

describe("diffDraft", () => {
  it("is undefined when nothing changed", () => {
    expect(diffDraft({ saved, draft: toDraft({ schedule: saved }) })).toBeUndefined();
  });

  it("sends only the changed channel and leaves quiet hours out", () => {
    const draft = toDraft({ schedule: saved });
    draft.channels[SLACK] = { ...draft.channels[SLACK]!, mode: "hourly" };
    const diff = diffDraft({ saved, draft });
    expect(diff?.quietHours).toBeUndefined();
    expect(diff?.channels?.map((c) => c.strategyId)).toEqual([SLACK]);
  });

  it("sends the whole quiet-hours block when any part changed", () => {
    const draft = toDraft({ schedule: saved });
    draft.quietHours = { ...draft.quietHours, criticalBypass: false };
    const diff = diffDraft({ saved, draft });
    expect(diff?.quietHours).toEqual(draft.quietHours);
    expect(diff?.channels).toBeUndefined();
  });
});

describe("validateDraft", () => {
  it("rejects an empty window only while quiet hours are on", () => {
    const draft = toDraft({ schedule: saved });
    draft.quietHours = { ...draft.quietHours, end: "22:00" };
    expect(validateDraft({ draft })).toContain("different start and end");
    draft.quietHours = { ...draft.quietHours, enabled: false };
    expect(validateDraft({ draft })).toBeUndefined();
  });
});

describe("describe helpers", () => {
  it("names the window, marking midnight spans", () => {
    expect(describeQuietWindow({ quietHours: saved.quietHours })).toBe(
      "10:00 PM to 7:00 AM the next day (Europe/Berlin)",
    );
    expect(
      describeQuietWindow({ quietHours: { ...saved.quietHours, start: "01:00", end: "05:00" } }),
    ).toBe("1:00 AM to 5:00 AM (Europe/Berlin)");
    expect(
      describeQuietWindow({ quietHours: { ...saved.quietHours, enabled: false } }),
    ).toBe("Quiet hours are off.");
  });

  it("explains each channel mode", () => {
    const base = { strategyId: SLACK, mode: "instant", dailyAt: "08:00", respectQuietHours: true } as const;
    expect(describeChannelMode({ channel: base })).toContain("except during quiet hours");
    expect(describeChannelMode({ channel: { ...base, respectQuietHours: false } })).toContain("even during");
    expect(describeChannelMode({ channel: { ...base, mode: "hourly" } })).toContain("each hour");
    expect(describeChannelMode({ channel: { ...base, mode: "daily" } })).toContain("every day at 8:00 AM");
  });
});

describe("time zones", () => {
  it("always includes the current zone and UTC, sorted and unique", () => {
    const zones = listTimeZones({ include: "Mars/Olympus" });
    expect(zones).toContain("Mars/Olympus");
    expect(zones).toContain("UTC");
    expect(new Set(zones).size).toBe(zones.length);
  });
});

describe("readLinkRequestId", () => {
  it("reads a uuid and ignores anything else", () => {
    expect(
      readLinkRequestId({ search: "?linkChannel=11111111-1111-4111-8111-111111111111" }),
    ).toBe("11111111-1111-4111-8111-111111111111");
    expect(readLinkRequestId({ search: "?linkChannel=<script>" })).toBeUndefined();
  });

  it("reads the team-button clicker only when it names a chat account", () => {
    expect(
      readLinkClicker({ search: "?linkChannel=x&linkClicker=notification-slack.slack%3AU1" }),
    ).toBe("notification-slack.slack:U1");
    expect(readLinkClicker({ search: "?linkClicker=nocolon" })).toBeUndefined();
    expect(readLinkClicker({ search: "?linkChannel=x" })).toBeUndefined();
    expect(readLinkRequestId({ search: "" })).toBeUndefined();
  });
});
