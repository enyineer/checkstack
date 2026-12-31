import { describe, expect, test } from "bun:test";
import {
  buildEscalationChain,
  computeScheduleSegments,
  DEFAULT_ESCALATION_TIMEOUT_MINUTES,
  layerSegments,
  mergeIntervals,
  nextShifts,
  participantsWithout,
  overlaySegments,
  precedenceForGroup,
  precedenceForSystem,
  resolveAttachment,
  restrictionWindows,
  segmentsToShifts,
  shiftsAt,
  type AttachmentDefinition,
  type LayerDefinition,
  type OverrideDefinition,
  type PolicyDefinition,
  type Segment,
} from "./resolution";

const d = (iso: string): Date => new Date(iso);

const layer = (over: Partial<LayerDefinition>): LayerDefinition => ({
  id: "l1",
  name: "Primary",
  position: 0,
  startDate: "2026-01-05",
  handoffTime: "09:00",
  rotationLength: 1,
  rotationUnit: "weeks",
  simultaneous: false,
  participants: ["a", "b", "c"],
  restrictions: [],
  ...over,
});

const seg = (start: string, end: string, ...userIds: string[]): Segment => ({
  start: d(start),
  end: d(end),
  userIds,
});

const show = (segments: Segment[]) =>
  segments.map(
    (s) =>
      `${s.start.toISOString()}..${s.end.toISOString()} ${s.userIds.join("+")}`,
  );

describe("layerSegments: rotation", () => {
  test("weekly rotation hands over at the handoff time, in participant order", () => {
    const out = layerSegments({
      layer: layer({}),
      timeZone: "UTC",
      from: d("2026-01-05T00:00:00Z"),
      to: d("2026-01-26T00:00:00Z"),
    });
    expect(show(out)).toEqual([
      "2026-01-05T09:00:00.000Z..2026-01-12T09:00:00.000Z a",
      "2026-01-12T09:00:00.000Z..2026-01-19T09:00:00.000Z b",
      "2026-01-19T09:00:00.000Z..2026-01-26T00:00:00.000Z c",
    ]);
  });

  test("the rotation wraps around after the last participant", () => {
    const out = layerSegments({
      layer: layer({}),
      timeZone: "UTC",
      from: d("2026-01-26T10:00:00Z"),
      to: d("2026-01-27T00:00:00Z"),
    });
    expect(show(out)).toEqual([
      "2026-01-26T10:00:00.000Z..2026-01-27T00:00:00.000Z a",
    ]);
  });

  test("nothing is on call before the start date", () => {
    expect(
      layerSegments({
        layer: layer({}),
        timeZone: "UTC",
        from: d("2026-01-01T00:00:00Z"),
        to: d("2026-01-05T08:59:00Z"),
      }),
    ).toEqual([]);
  });

  test("a window far after the start finds the right participant", () => {
    // 100 weeks after the start: 100 % 3 = 1 -> b.
    const out = layerSegments({
      layer: layer({}),
      timeZone: "UTC",
      from: d("2027-12-06T10:00:00Z"),
      to: d("2027-12-06T11:00:00Z"),
    });
    expect(out.map((s) => s.userIds)).toEqual([["b"]]);
  });

  test("hourly rotation is absolute", () => {
    const out = layerSegments({
      layer: layer({
        rotationUnit: "hours",
        rotationLength: 12,
        startDate: "2026-01-01",
        handoffTime: "08:00",
        participants: ["a", "b"],
      }),
      timeZone: "UTC",
      from: d("2026-01-01T07:00:00Z"),
      to: d("2026-01-02T09:00:00Z"),
    });
    expect(show(out)).toEqual([
      "2026-01-01T08:00:00.000Z..2026-01-01T20:00:00.000Z a",
      "2026-01-01T20:00:00.000Z..2026-01-02T08:00:00.000Z b",
      "2026-01-02T08:00:00.000Z..2026-01-02T09:00:00.000Z a",
    ]);
  });

  test("multi-day rotation lengths", () => {
    const out = layerSegments({
      layer: layer({
        rotationUnit: "days",
        rotationLength: 3,
        participants: ["a", "b"],
      }),
      timeZone: "UTC",
      from: d("2026-01-05T09:00:00Z"),
      to: d("2026-01-11T09:00:00Z"),
    });
    expect(show(out)).toEqual([
      "2026-01-05T09:00:00.000Z..2026-01-08T09:00:00.000Z a",
      "2026-01-08T09:00:00.000Z..2026-01-11T09:00:00.000Z b",
    ]);
  });

  test("a corrupt rotation length of zero covers nothing instead of looping", () => {
    expect(
      layerSegments({
        layer: layer({ rotationLength: 0 }),
        timeZone: "UTC",
        from: d("2026-01-05T00:00:00Z"),
        to: d("2026-02-05T00:00:00Z"),
      }),
    ).toEqual([]);
  });

  test("an empty layer covers nothing", () => {
    expect(
      layerSegments({
        layer: layer({ participants: [] }),
        timeZone: "UTC",
        from: d("2026-01-05T00:00:00Z"),
        to: d("2026-02-05T00:00:00Z"),
      }),
    ).toEqual([]);
  });

  test("a simultaneous layer puts everyone on call at once from the start", () => {
    const out = layerSegments({
      layer: layer({ simultaneous: true, participants: ["a", "b"] }),
      timeZone: "UTC",
      from: d("2026-01-01T00:00:00Z"),
      to: d("2026-01-10T00:00:00Z"),
    });
    expect(show(out)).toEqual([
      "2026-01-05T09:00:00.000Z..2026-01-10T00:00:00.000Z a+b",
    ]);
  });
});

describe("layerSegments: time zones and DST", () => {
  test("a daily handoff stays at the same local time across the spring DST change", () => {
    const out = layerSegments({
      layer: layer({
        rotationUnit: "days",
        startDate: "2026-03-27",
        participants: ["a", "b", "c"],
      }),
      timeZone: "Europe/Berlin",
      from: d("2026-03-27T00:00:00Z"),
      to: d("2026-03-31T00:00:00Z"),
    });
    expect(show(out)).toEqual([
      "2026-03-27T08:00:00.000Z..2026-03-28T08:00:00.000Z a",
      "2026-03-28T08:00:00.000Z..2026-03-29T07:00:00.000Z b",
      "2026-03-29T07:00:00.000Z..2026-03-30T07:00:00.000Z c",
      "2026-03-30T07:00:00.000Z..2026-03-31T00:00:00.000Z a",
    ]);
    // The shift over the change is 23 hours long.
    expect(out[1]!.end.getTime() - out[1]!.start.getTime()).toBe(
      23 * 3_600_000,
    );
  });

  test("the autumn change makes the shift 25 hours long", () => {
    const out = layerSegments({
      layer: layer({
        rotationUnit: "days",
        startDate: "2026-10-24",
        participants: ["a", "b"],
      }),
      timeZone: "Europe/Berlin",
      from: d("2026-10-24T00:00:00Z"),
      to: d("2026-10-27T00:00:00Z"),
    });
    expect(show(out)).toEqual([
      "2026-10-24T07:00:00.000Z..2026-10-25T08:00:00.000Z a",
      "2026-10-25T08:00:00.000Z..2026-10-26T08:00:00.000Z b",
      "2026-10-26T08:00:00.000Z..2026-10-27T00:00:00.000Z a",
    ]);
    expect(out[0]!.end.getTime() - out[0]!.start.getTime()).toBe(
      25 * 3_600_000,
    );
  });

  test("a weekly handoff in a negative-offset zone", () => {
    const out = layerSegments({
      layer: layer({ participants: ["a", "b"] }),
      timeZone: "America/New_York",
      from: d("2026-01-05T00:00:00Z"),
      to: d("2026-01-13T00:00:00Z"),
    });
    expect(show(out)).toEqual([
      "2026-01-05T14:00:00.000Z..2026-01-12T14:00:00.000Z a",
      "2026-01-12T14:00:00.000Z..2026-01-13T00:00:00.000Z b",
    ]);
  });
});

describe("layerSegments: rotations in hours", () => {
  const starts = (rotationLength: number, day: string, startDate = "2026-01-05") =>
    layerSegments({
      layer: layer({ rotationUnit: "hours", rotationLength, startDate, participants: ["day", "night"] }),
      timeZone: "Europe/Berlin",
      from: d(`${day}T00:00:00Z`),
      to: d(`${day}T23:00:00Z`),
    });

  test("12 hour shifts hand over at the same local times in winter and summer", () => {
    expect(show(starts(12, "2026-02-02"))).toEqual([
      "2026-02-02T00:00:00.000Z..2026-02-02T08:00:00.000Z night",
      "2026-02-02T08:00:00.000Z..2026-02-02T20:00:00.000Z day",
      "2026-02-02T20:00:00.000Z..2026-02-02T23:00:00.000Z night",
    ]);
    expect(show(starts(12, "2026-07-06"))).toEqual([
      "2026-07-06T00:00:00.000Z..2026-07-06T07:00:00.000Z night",
      "2026-07-06T07:00:00.000Z..2026-07-06T19:00:00.000Z day",
      "2026-07-06T19:00:00.000Z..2026-07-06T23:00:00.000Z night",
    ]);
  });

  test("48 hours are two local days", () => {
    const summer = starts(48, "2026-07-06").map((s) => s.start.toISOString());
    expect(summer).toContain("2026-07-06T07:00:00.000Z");
  });

  test("hourly shifts cover both days of a clock change without a gap or an overlap", () => {
    for (const day of ["2026-03-29", "2026-10-25"]) {
      const out = starts(1, day, "2026-03-20");
      expect(out[0]?.start.toISOString()).toBe(`${day}T00:00:00.000Z`);
      for (const [index, segment] of out.entries()) {
        expect(segment.end > segment.start).toBe(true);
        const next = out[index + 1];
        if (next) expect(segment.end).toEqual(next.start);
      }
      expect(out.at(-1)?.end.toISOString()).toBe(`${day}T23:00:00.000Z`);
    }
  });

  test("a length without fixed times of day counts elapsed hours", () => {
    const out = starts(5, "2026-07-06");
    for (const segment of out.slice(1, -1)) {
      expect(segment.end.getTime() - segment.start.getTime()).toBe(5 * 3_600_000);
    }
  });
});

describe("participantsWithout", () => {
  const onCall = (participants: string[], at: string, extra: Partial<LayerDefinition> = {}) =>
    layerSegments({
      layer: layer({ participants, ...extra }),
      timeZone: "UTC",
      from: d(at),
      to: new Date(d(at).getTime() + 60_000),
    })[0]?.userIds;
  // Week 5 of a weekly rotation: B is on call.
  const at = "2026-02-11T12:00:00Z";
  const remove = (userId: string, extra: Partial<LayerDefinition> = {}, when = at) =>
    participantsWithout({
      layer: layer({ participants: ["a", "b", "c", "d"], ...extra }),
      timeZone: "UTC",
      userId,
      at: d(when),
    });

  test("the person on call keeps the shift and the others follow in order", () => {
    expect(onCall(["a", "b", "c", "d"], at)).toEqual(["b"]);
    for (const [gone, next] of [["d", "c"], ["a", "c"], ["c", "d"]] as const) {
      const rest = remove(gone);
      expect(rest.toSorted()).toEqual(["a", "b", "c", "d"].filter((id) => id !== gone));
      expect(onCall(rest, at)).toEqual(["b"]);
      expect(onCall(rest, "2026-02-18T12:00:00Z")).toEqual([next]);
    }
  });

  test("the next person takes over from the person who left", () => {
    expect(onCall(remove("b"), at)).toEqual(["c"]);
  });

  test("a rotation that has not started keeps its order", () => {
    expect(remove("b", {}, "2025-12-01T00:00:00Z")).toEqual(["a", "c", "d"]);
  });

  test("the last person, and a layer without a rotation", () => {
    expect(remove("a", { participants: ["a"] })).toEqual([]);
    expect(remove("b", { simultaneous: true })).toEqual(["a", "c", "d"]);
  });
});

describe("restrictions", () => {
  const weekdays = { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" };

  test("restrictionWindows lists the windows inside the range", () => {
    const windows = restrictionWindows({
      restrictions: [weekdays],
      timeZone: "UTC",
      from: d("2026-01-09T00:00:00Z"), // Friday
      to: d("2026-01-13T00:00:00Z"), // Tuesday
    });
    expect(
      windows.map((w) => `${w.start.toISOString()}..${w.end.toISOString()}`),
    ).toEqual([
      "2026-01-09T09:00:00.000Z..2026-01-09T17:00:00.000Z",
      "2026-01-12T09:00:00.000Z..2026-01-12T17:00:00.000Z",
    ]);
  });

  test("a restricted layer only covers its windows", () => {
    const out = layerSegments({
      layer: layer({ participants: ["a"], restrictions: [weekdays] }),
      timeZone: "UTC",
      from: d("2026-01-05T00:00:00Z"),
      to: d("2026-01-12T00:00:00Z"),
    });
    expect(out).toHaveLength(5);
    expect(out[0]!.start.toISOString()).toBe("2026-01-05T09:00:00.000Z");
    expect(out[4]!.end.toISOString()).toBe("2026-01-09T17:00:00.000Z");
  });

  test("a window past midnight runs into the next day", () => {
    const night = { days: [1, 2, 3, 4, 5], start: "22:00", end: "06:00" };
    const out = layerSegments({
      layer: layer({ participants: ["a"], restrictions: [night] }),
      timeZone: "UTC",
      from: d("2026-01-09T00:00:00Z"),
      to: d("2026-01-12T12:00:00Z"),
    });
    const text = show(out);
    // Friday 22:00 -> Saturday 06:00 is covered; Saturday and Sunday nights are not.
    expect(text).toContain(
      "2026-01-09T22:00:00.000Z..2026-01-10T06:00:00.000Z a",
    );
    expect(text.some((t) => t.startsWith("2026-01-10T22:00"))).toBe(false);
    expect(text.some((t) => t.startsWith("2026-01-11T22:00"))).toBe(false);
  });

  test("a window that began before the range still counts", () => {
    const night = { days: [1, 2, 3, 4, 5], start: "22:00", end: "06:00" };
    const out = layerSegments({
      layer: layer({ participants: ["a"], restrictions: [night] }),
      timeZone: "UTC",
      from: d("2026-01-10T01:00:00Z"),
      to: d("2026-01-10T12:00:00Z"),
    });
    expect(show(out)).toEqual([
      "2026-01-10T01:00:00.000Z..2026-01-10T06:00:00.000Z a",
    ]);
  });

  test("restrictions follow the local clock of the zone", () => {
    const out = layerSegments({
      layer: layer({ participants: ["a"], restrictions: [weekdays] }),
      timeZone: "Europe/Berlin",
      from: d("2026-07-06T00:00:00Z"), // Monday
      to: d("2026-07-07T00:00:00Z"),
    });
    expect(show(out)).toEqual([
      "2026-07-06T07:00:00.000Z..2026-07-06T15:00:00.000Z a",
    ]);
  });

  test("two restrictions on one day are both honored", () => {
    const windows = restrictionWindows({
      restrictions: [
        { days: [1], start: "08:00", end: "10:00" },
        { days: [1], start: "09:00", end: "12:00" },
      ],
      timeZone: "UTC",
      from: d("2026-01-05T00:00:00Z"),
      to: d("2026-01-06T00:00:00Z"),
    });
    expect(windows).toHaveLength(1);
    expect(windows[0]!.start.toISOString()).toBe("2026-01-05T08:00:00.000Z");
    expect(windows[0]!.end.toISOString()).toBe("2026-01-05T12:00:00.000Z");
  });
});

describe("overlay and composition", () => {
  test("the top layer wins where it has coverage and the base shows elsewhere", () => {
    const out = overlaySegments({
      base: [seg("2026-01-01T00:00:00Z", "2026-01-01T12:00:00Z", "x")],
      top: [seg("2026-01-01T03:00:00Z", "2026-01-01T05:00:00Z", "y")],
    });
    expect(show(out)).toEqual([
      "2026-01-01T00:00:00.000Z..2026-01-01T03:00:00.000Z x",
      "2026-01-01T03:00:00.000Z..2026-01-01T05:00:00.000Z y",
      "2026-01-01T05:00:00.000Z..2026-01-01T12:00:00.000Z x",
    ]);
  });

  test("a gap in both stays a gap", () => {
    const out = overlaySegments({
      base: [seg("2026-01-01T00:00:00Z", "2026-01-01T01:00:00Z", "x")],
      top: [seg("2026-01-01T02:00:00Z", "2026-01-01T03:00:00Z", "y")],
    });
    expect(show(out)).toEqual([
      "2026-01-01T00:00:00.000Z..2026-01-01T01:00:00.000Z x",
      "2026-01-01T02:00:00.000Z..2026-01-01T03:00:00.000Z y",
    ]);
  });

  test("touching segments of the same people merge", () => {
    const out = overlaySegments({
      base: [],
      top: [
        seg("2026-01-01T00:00:00Z", "2026-01-01T01:00:00Z", "x"),
        seg("2026-01-01T01:00:00Z", "2026-01-01T02:00:00Z", "x"),
      ],
    });
    expect(show(out)).toEqual([
      "2026-01-01T00:00:00.000Z..2026-01-01T02:00:00.000Z x",
    ]);
  });

  test("a higher layer beats a lower one during its restriction window", () => {
    const top = layer({
      id: "top",
      name: "Business hours",
      position: 0,
      participants: ["x"],
      restrictions: [{ days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" }],
    });
    const base = layer({
      id: "base",
      name: "Always",
      position: 1,
      participants: ["y"],
      rotationUnit: "weeks",
    });
    const { final } = computeScheduleSegments({
      layers: [base, top], // order of the input does not matter: position does
      overrides: [],
      timeZone: "UTC",
      from: d("2026-01-05T09:00:00Z"),
      to: d("2026-01-05T20:00:00Z"),
    });
    expect(show(final)).toEqual([
      "2026-01-05T09:00:00.000Z..2026-01-05T17:00:00.000Z x",
      "2026-01-05T17:00:00.000Z..2026-01-05T20:00:00.000Z y",
    ]);
  });

  test("the result keeps each layer's own coverage, highest priority first", () => {
    const result = computeScheduleSegments({
      layers: [
        layer({ id: "l2", position: 1, participants: ["y"] }),
        layer({ id: "l1", position: 0, participants: ["x"] }),
      ],
      overrides: [],
      timeZone: "UTC",
      from: d("2026-01-05T09:00:00Z"),
      to: d("2026-01-06T00:00:00Z"),
    });
    expect(result.layers.map((l) => l.layerId)).toEqual(["l1", "l2"]);
  });
});

describe("overrides", () => {
  const base = layer({ participants: ["a"] });
  const override = (over: Partial<OverrideDefinition>): OverrideDefinition => ({
    id: "o1",
    userId: "z",
    start: d("2026-01-06T00:00:00Z"),
    end: d("2026-01-06T12:00:00Z"),
    createdAt: d("2026-01-01T00:00:00Z"),
    ...over,
  });

  test("an override replaces the rotation for its period only", () => {
    const { final } = computeScheduleSegments({
      layers: [base],
      overrides: [override({})],
      timeZone: "UTC",
      from: d("2026-01-05T09:00:00Z"),
      to: d("2026-01-07T00:00:00Z"),
    });
    expect(show(final)).toEqual([
      "2026-01-05T09:00:00.000Z..2026-01-06T00:00:00.000Z a",
      "2026-01-06T00:00:00.000Z..2026-01-06T12:00:00.000Z z",
      "2026-01-06T12:00:00.000Z..2026-01-07T00:00:00.000Z a",
    ]);
  });

  test("an override covers a gap in the layers", () => {
    const { final } = computeScheduleSegments({
      layers: [],
      overrides: [override({})],
      timeZone: "UTC",
      from: d("2026-01-05T00:00:00Z"),
      to: d("2026-01-07T00:00:00Z"),
    });
    expect(show(final)).toEqual([
      "2026-01-06T00:00:00.000Z..2026-01-06T12:00:00.000Z z",
    ]);
  });

  test("the newer of two overlapping overrides wins", () => {
    const { final } = computeScheduleSegments({
      layers: [],
      overrides: [
        override({
          id: "old",
          userId: "p",
          start: d("2026-01-06T00:00:00Z"),
          end: d("2026-01-06T10:00:00Z"),
          createdAt: d("2026-01-01T00:00:00Z"),
        }),
        override({
          id: "new",
          userId: "q",
          start: d("2026-01-06T04:00:00Z"),
          end: d("2026-01-06T06:00:00Z"),
          createdAt: d("2026-01-02T00:00:00Z"),
        }),
      ],
      timeZone: "UTC",
      from: d("2026-01-06T00:00:00Z"),
      to: d("2026-01-07T00:00:00Z"),
    });
    expect(show(final)).toEqual([
      "2026-01-06T00:00:00.000Z..2026-01-06T04:00:00.000Z p",
      "2026-01-06T04:00:00.000Z..2026-01-06T06:00:00.000Z q",
      "2026-01-06T06:00:00.000Z..2026-01-06T10:00:00.000Z p",
    ]);
  });

  test("an override outside the window is ignored and one crossing it is clipped", () => {
    const { final } = computeScheduleSegments({
      layers: [],
      overrides: [
        override({
          id: "before",
          start: d("2025-12-01T00:00:00Z"),
          end: d("2025-12-02T00:00:00Z"),
        }),
        override({
          id: "cross",
          userId: "k",
          start: d("2026-01-06T20:00:00Z"),
          end: d("2026-01-08T00:00:00Z"),
        }),
      ],
      timeZone: "UTC",
      from: d("2026-01-06T00:00:00Z"),
      to: d("2026-01-07T00:00:00Z"),
    });
    expect(show(final)).toEqual([
      "2026-01-06T20:00:00.000Z..2026-01-07T00:00:00.000Z k",
    ]);
  });
});

describe("shifts", () => {
  test("a person on call over consecutive rotations is one shift", () => {
    const { final } = computeScheduleSegments({
      layers: [layer({ participants: ["a"] })],
      overrides: [],
      timeZone: "UTC",
      from: d("2026-01-05T09:00:00Z"),
      to: d("2026-01-26T09:00:00Z"),
    });
    expect(segmentsToShifts({ segments: final })).toHaveLength(1);
  });

  test("simultaneous people each get their own shift", () => {
    const shifts = segmentsToShifts({
      segments: [seg("2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z", "b", "a")],
    });
    expect(shifts.map((s) => s.userId)).toEqual(["a", "b"]);
  });

  test("shiftsAt treats a shift as [start, end)", () => {
    const shifts = segmentsToShifts({
      segments: [
        seg("2026-01-01T00:00:00Z", "2026-01-01T12:00:00Z", "a"),
        seg("2026-01-01T12:00:00Z", "2026-01-02T00:00:00Z", "b"),
      ],
    });
    expect(
      shiftsAt({ shifts, at: d("2026-01-01T11:59:59Z") }).map((s) => s.userId),
    ).toEqual(["a"]);
    expect(
      shiftsAt({ shifts, at: d("2026-01-01T12:00:00Z") }).map((s) => s.userId),
    ).toEqual(["b"]);
    expect(shiftsAt({ shifts, at: d("2026-01-02T00:00:00Z") })).toEqual([]);
  });

  test("nextShifts is the next handoff to different people, skipping the same person", () => {
    const shifts = segmentsToShifts({
      segments: [
        seg("2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z", "a"),
        seg("2026-01-02T00:00:00Z", "2026-01-03T00:00:00Z", "b"),
      ],
    });
    expect(
      nextShifts({ shifts, at: d("2026-01-01T06:00:00Z") }).map(
        (s) => s.userId,
      ),
    ).toEqual(["b"]);
    expect(nextShifts({ shifts, at: d("2026-01-02T06:00:00Z") })).toEqual([]);
  });

  test("nextShifts finds the next shift when nobody is on call now", () => {
    const shifts = segmentsToShifts({
      segments: [seg("2026-01-02T00:00:00Z", "2026-01-03T00:00:00Z", "b")],
    });
    expect(
      nextShifts({ shifts, at: d("2026-01-01T00:00:00Z") }).map(
        (s) => s.userId,
      ),
    ).toEqual(["b"]);
  });
});

describe("mergeIntervals", () => {
  test("merges overlapping and touching intervals and drops empty ones", () => {
    const out = mergeIntervals({
      intervals: [
        { start: d("2026-01-01T03:00:00Z"), end: d("2026-01-01T05:00:00Z") },
        { start: d("2026-01-01T00:00:00Z"), end: d("2026-01-01T03:00:00Z") },
        { start: d("2026-01-01T09:00:00Z"), end: d("2026-01-01T09:00:00Z") },
      ],
    });
    expect(out).toHaveLength(1);
    expect(out[0]!.end.toISOString()).toBe("2026-01-01T05:00:00.000Z");
  });
});

describe("attachment precedence: system > group > team", () => {
  const attachments: AttachmentDefinition[] = [
    {
      id: "t",
      targetKind: "team",
      targetId: "team1",
      scheduleId: "s-team",
      policyId: null,
    },
    {
      id: "g2",
      targetKind: "group",
      targetId: "group-b",
      scheduleId: "s-group-b",
      policyId: null,
    },
    {
      id: "g1",
      targetKind: "group",
      targetId: "group-a",
      scheduleId: "s-group-a",
      policyId: "p1",
    },
    {
      id: "s",
      targetKind: "system",
      targetId: "sys1",
      scheduleId: "s-system",
      policyId: null,
    },
  ];

  test("the system's own attachment wins", () => {
    const found = resolveAttachment({
      precedence: precedenceForSystem({
        systemId: "sys1",
        groupIds: ["group-a"],
        teamIds: ["team1"],
      }),
      attachments,
    });
    expect(found?.attachment.scheduleId).toBe("s-system");
    expect(found?.via).toEqual({ kind: "system", id: "sys1" });
  });

  test("without its own, a group's wins over the owning team's", () => {
    const found = resolveAttachment({
      precedence: precedenceForSystem({
        systemId: "sys2",
        groupIds: ["group-a"],
        teamIds: ["team1"],
      }),
      attachments,
    });
    expect(found?.attachment.scheduleId).toBe("s-group-a");
    expect(found?.via.kind).toBe("group");
  });

  test("several groups with an attachment resolve by group id, whatever the input order", () => {
    const one = resolveAttachment({
      precedence: precedenceForSystem({
        systemId: "sys2",
        groupIds: ["group-b", "group-a"],
        teamIds: [],
      }),
      attachments,
    });
    const two = resolveAttachment({
      precedence: precedenceForSystem({
        systemId: "sys2",
        groupIds: ["group-a", "group-b"],
        teamIds: [],
      }),
      attachments,
    });
    expect(one?.attachment.id).toBe("g1");
    expect(two?.attachment.id).toBe("g1");
  });

  test("a group without an attachment is skipped for the owning team's", () => {
    const found = resolveAttachment({
      precedence: precedenceForSystem({
        systemId: "sys2",
        groupIds: ["group-z"],
        teamIds: ["team1"],
      }),
      attachments,
    });
    expect(found?.attachment.scheduleId).toBe("s-team");
    expect(found?.via).toEqual({ kind: "team", id: "team1" });
  });

  test("nothing attached anywhere is null", () => {
    expect(
      resolveAttachment({
        precedence: precedenceForSystem({
          systemId: "sys9",
          groupIds: [],
          teamIds: [],
        }),
        attachments,
      }),
    ).toBeNull();
  });

  test("a group looks at itself, then its owning team", () => {
    const precedence = precedenceForGroup({
      groupId: "group-z",
      teamIds: ["team1"],
    });
    expect(
      resolveAttachment({ precedence, attachments })?.attachment.scheduleId,
    ).toBe("s-team");
  });

  test("the first owning team with an attachment wins", () => {
    const found = resolveAttachment({
      precedence: precedenceForSystem({
        systemId: "s",
        groupIds: [],
        teamIds: ["team0", "team1"],
      }),
      attachments,
    });
    expect(found?.via.id).toBe("team1");
  });
});

describe("buildEscalationChain", () => {
  const policy: PolicyDefinition = {
    id: "p1",
    name: "Default",
    repeatCount: 2,
    levels: [
      {
        id: "lv2",
        position: 1,
        timeoutMinutes: 30,
        callFlowId: "flow-urgent",
        targets: [
          { kind: "team", id: "team1" },
          { kind: "user", id: "boss" },
        ],
      },
      {
        id: "lv1",
        position: 0,
        timeoutMinutes: 10,
        callFlowId: null,
        targets: [
          { kind: "schedule", id: "primary" },
          { kind: "schedule", id: "secondary" },
        ],
      },
    ],
  };

  test("resolves each level's targets and orders the levels", () => {
    const chain = buildEscalationChain({
      policy,
      fallbackScheduleId: "primary",
      onCallBySchedule: new Map([
        ["primary", ["alice"]],
        ["secondary", ["alice", "bob"]],
      ]),
      membersByTeam: new Map([["team1", ["carol", "boss"]]]),
    });
    expect(chain.policyId).toBe("p1");
    expect(chain.repeatCount).toBe(2);
    expect(chain.levels.map((l) => l.position)).toEqual([0, 1]);
    expect(chain.levels[0]!.userIds).toEqual(["alice", "bob"]);
    expect(chain.levels[0]!.timeoutMinutes).toBe(10);
    expect(chain.levels[1]!.userIds).toEqual(["carol", "boss"]);
    expect(chain.levels[1]!.callFlowId).toBe("flow-urgent");
  });

  test("a schedule or team that resolves to nobody reaches nobody", () => {
    const chain = buildEscalationChain({
      policy,
      fallbackScheduleId: "primary",
      onCallBySchedule: new Map(),
      membersByTeam: new Map(),
    });
    expect(chain.levels[0]!.userIds).toEqual([]);
    expect(chain.levels[1]!.userIds).toEqual(["boss"]);
  });

  test("without a policy the chain is one level on the attachment's schedule", () => {
    const chain = buildEscalationChain({
      policy: null,
      fallbackScheduleId: "primary",
      onCallBySchedule: new Map([["primary", ["alice"]]]),
      membersByTeam: new Map(),
    });
    expect(chain.policyId).toBeNull();
    expect(chain.repeatCount).toBe(0);
    expect(chain.levels).toHaveLength(1);
    expect(chain.levels[0]!.timeoutMinutes).toBe(
      DEFAULT_ESCALATION_TIMEOUT_MINUTES,
    );
    expect(chain.levels[0]!.userIds).toEqual(["alice"]);
  });
});
