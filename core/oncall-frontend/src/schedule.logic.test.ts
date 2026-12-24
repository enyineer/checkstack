import { describe, expect, test } from "bun:test";
import type { ScheduleDetail } from "@checkstack/oncall-common";
import {
  deriveScheduleErrors,
  describeDays,
  describeLayer,
  formatLocalDate,
  parseLocalDate,
  draftFromSchedule,
  isScheduleDraftDirty,
  layerInputsFromDraft,
  localDateString,
  newLayerDraft,
  newScheduleDraft,
  overrideIssue,
  overrideRange,
  previewDraft,
  previewRange,
  scheduleIssues,
  type ScheduleDraft,
} from "./schedule.logic";

const now = new Date("2026-01-14T10:00:00Z");

function filled(): ScheduleDraft {
  const draft = newScheduleDraft({ now, timeZone: "UTC" });
  draft.name = "Platform";
  draft.layers[0]!.participants = ["alice", "bob"];
  return draft;
}

describe("new drafts", () => {
  test("start on today's local date with a Primary layer", () => {
    const draft = newScheduleDraft({
      now: new Date("2026-01-14T23:30:00Z"),
      timeZone: "Asia/Tokyo",
    });
    // 23:30Z is already the 15th in Tokyo.
    expect(draft.layers[0]).toMatchObject({
      name: "Primary",
      startDate: "2026-01-15",
      handoffTime: "09:00",
    });
    expect(localDateString({ at: now, timeZone: "UTC" })).toBe("2026-01-14");
  });

  test("further layers are numbered and get distinct keys", () => {
    const a = newLayerDraft({ index: 1, now, timeZone: "UTC" });
    const b = newLayerDraft({ index: 2, now, timeZone: "UTC" });
    expect([a.name, b.name]).toEqual(["Layer 2", "Layer 3"]);
    expect(a.key).not.toBe(b.key);
  });
});

describe("deriveScheduleErrors", () => {
  test("a complete draft has no blockers", () => {
    const draft = filled();
    const errors = deriveScheduleErrors({ draft });
    expect(scheduleIssues({ errors, draft })).toEqual([]);
  });

  test("a new draft is blocked on its name and on people", () => {
    const draft = newScheduleDraft({ now, timeZone: "UTC" });
    const messages = scheduleIssues({
      errors: deriveScheduleErrors({ draft }),
      draft,
    }).map((i) => i.message);
    expect(messages).toEqual([
      "Enter a name.",
      "Primary needs at least one person.",
    ]);
  });

  test("no layer at all is a blocker on the layers section", () => {
    const draft = { ...filled(), layers: [] };
    const issues = scheduleIssues({
      errors: deriveScheduleErrors({ draft }),
      draft,
    });
    expect(issues.map((i) => i.section)).toEqual(["layers"]);
  });

  test("an unknown time zone, a repeated person and a bad restriction each block", () => {
    const draft = filled();
    draft.timeZone = "Mars/Base";
    draft.layers[0]!.participants = ["a", "a"];
    expect(deriveScheduleErrors({ draft }).timeZone).toBeDefined();
    expect(
      deriveScheduleErrors({ draft }).layer[draft.layers[0]!.key],
    ).toContain("twice");

    const second = filled();
    second.layers[0]!.restrictions = [
      { days: [1], start: "09:00", end: "09:00" },
    ];
    expect(
      deriveScheduleErrors({ draft: second }).layer[second.layers[0]!.key],
    ).toContain("time window");
  });

  test("a simultaneous layer needs no rotation length", () => {
    const draft = filled();
    draft.layers[0]!.simultaneous = true;
    draft.layers[0]!.rotationLength = 0;
    expect(deriveScheduleErrors({ draft }).layer).toEqual({});
  });
});

describe("drafts and inputs", () => {
  const saved: ScheduleDetail = {
    id: "s1",
    name: "Platform",
    description: null,
    timeZone: "Europe/Berlin",
    providerId: "oncall.native",
    providerConfigRef: null,
    externalScheduleId: null,
    createdAt: now,
    updatedAt: now,
    overrides: [],
    people: [],
    layers: [
      {
        id: "l2",
        scheduleId: "s1",
        position: 1,
        name: "Backup",
        startDate: "2026-01-05",
        handoffTime: "00:00",
        rotationLength: 1,
        rotationUnit: "days",
        simultaneous: false,
        participants: ["c"],
        restrictions: [],
      },
      {
        id: "l1",
        scheduleId: "s1",
        position: 0,
        name: "Primary",
        startDate: "2026-01-05",
        handoffTime: "09:00",
        rotationLength: 1,
        rotationUnit: "weeks",
        simultaneous: false,
        participants: ["a", "b"],
        restrictions: [{ days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" }],
      },
    ],
  };

  test("draftFromSchedule orders layers by priority and round-trips to the input", () => {
    const draft = draftFromSchedule({ schedule: saved });
    expect(draft.layers.map((l) => l.name)).toEqual(["Primary", "Backup"]);
    const inputs = layerInputsFromDraft({ draft });
    expect(inputs[0]).toMatchObject({
      name: "Primary",
      participants: ["a", "b"],
    });
    expect(inputs[0]!.restrictions).toEqual(saved.layers[1]!.restrictions);
  });

  test("an untouched draft is not dirty and an edit is", () => {
    const baseline = draftFromSchedule({ schedule: saved });
    const draft = draftFromSchedule({ schedule: saved });
    expect(isScheduleDraftDirty({ draft, baseline })).toBe(false);
    draft.layers[0]!.participants.push("z");
    expect(isScheduleDraftDirty({ draft, baseline })).toBe(true);
  });
});

describe("previewDraft", () => {
  test("shows the rotation per layer and the final result, with names", () => {
    const draft = filled();
    draft.layers[0]!.startDate = "2026-01-05";
    const preview = previewDraft({
      draft,
      overrides: [],
      people: new Map([
        ["alice", "Alice"],
        ["bob", "Bob"],
      ]),
      from: new Date("2026-01-05T00:00:00Z"),
      to: new Date("2026-01-20T00:00:00Z"),
    });
    expect(preview.final.map((s) => s.user.name)).toEqual([
      "Alice",
      "Bob",
      "Alice",
    ]);
    expect(preview.layers).toHaveLength(1);
    expect(preview.layers[0]!.name).toBe("Primary");
  });

  test("overrides show in the final result only", () => {
    const draft = filled();
    draft.layers[0]!.startDate = "2026-01-05";
    const preview = previewDraft({
      draft,
      overrides: [
        {
          id: "o",
          scheduleId: "s",
          userId: "zed",
          start: new Date("2026-01-06T00:00:00Z"),
          end: new Date("2026-01-07T00:00:00Z"),
          createdAt: now,
        },
      ],
      people: new Map(),
      from: new Date("2026-01-05T00:00:00Z"),
      to: new Date("2026-01-12T00:00:00Z"),
    });
    expect(preview.final.some((s) => s.user.userId === "zed")).toBe(true);
    expect(preview.layers[0]!.shifts.some((s) => s.user.userId === "zed")).toBe(
      false,
    );
  });

  test("an invalid zone previews in UTC instead of throwing", () => {
    const draft = filled();
    draft.timeZone = "Nowhere/Land";
    expect(() =>
      previewDraft({
        draft,
        overrides: [],
        people: new Map(),
        from: now,
        to: new Date(now.getTime() + 86_400_000),
      }),
    ).not.toThrow();
  });
});

describe("descriptions", () => {
  test("describeDays", () => {
    expect(describeDays({ days: [1, 2, 3, 4, 5] })).toBe("Mon to Fri");
    expect(describeDays({ days: [6, 7] })).toBe("Sat, Sun");
    expect(describeDays({ days: [1, 3] })).toBe("Mon, Wed");
    expect(describeDays({ days: [1, 2, 3, 4, 5, 6, 7] })).toBe("every day");
  });

  test("describeLayer reads like a sentence", () => {
    const layer = filled().layers[0]!;
    expect(describeLayer({ layer })).toBe(
      "2 people. Rotates every week, handoff 9:00 AM. Always on.",
    );
    layer.rotationLength = 2;
    layer.restrictions = [
      { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" },
    ];
    expect(describeLayer({ layer })).toBe(
      "2 people. Rotates every 2 weeks, handoff 9:00 AM. On call Mon to Fri, 9:00 AM to 5:00 PM.",
    );
    layer.simultaneous = true;
    expect(describeLayer({ layer })).toContain("Everyone on call together");
  });

  test("a layer without people says so instead of '0 people. Always on.' (GH-64)", () => {
    const layer = newScheduleDraft({ now, timeZone: "UTC" }).layers[0]!;
    const text = describeLayer({ layer });
    expect(text).toStartWith("Nobody yet");
    expect(text).not.toContain("0 people");
    expect(text).not.toContain("Always on");
  });

  test("the preview covers whole days in the schedule's zone, also across a clock change", () => {
    const range = previewRange({
      now: new Date("2026-03-20T16:30:00Z"),
      timeZone: "Europe/Berlin",
    });
    expect(range.from.toISOString()).toBe("2026-03-19T23:00:00.000Z");
    // Summer time starts on 29 March: midnight is an hour earlier in UTC.
    expect(range.to.toISOString()).toBe("2026-04-02T22:00:00.000Z");
  });
});

describe("overrides", () => {
  test("overrideRange adds the duration", () => {
    const { start, end } = overrideRange({
      start: now,
      durationMs: 8 * 3_600_000,
    });
    expect(end.getTime() - start.getTime()).toBe(8 * 3_600_000);
  });

  test("overrideIssue says what is missing", () => {
    expect(overrideIssue({ userId: undefined, start: now, end: now })).toBe(
      "Choose who covers.",
    );
    expect(
      overrideIssue({ userId: "a", start: undefined, end: now }),
    ).toContain("starts and ends");
    expect(overrideIssue({ userId: "a", start: now, end: now })).toContain(
      "end after",
    );
    expect(
      overrideIssue({
        userId: "a",
        start: now,
        end: new Date(now.getTime() + 1),
      }),
    ).toBeNull();
  });
});

describe("parseLocalDate / formatLocalDate", () => {
  test("round-trips a plain day without a zone shift", () => {
    const date = parseLocalDate({ text: "2026-12-21" });
    expect(date && formatLocalDate({ date })).toBe("2026-12-21");
  });

  test("rejects text that is not a real day", () => {
    expect(parseLocalDate({ text: "" })).toBeUndefined();
    expect(parseLocalDate({ text: "2026-02-31" })).toBeUndefined();
  });
});
