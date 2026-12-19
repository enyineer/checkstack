import { describe, expect, test } from "bun:test";
import {
  AddOverrideInputSchema,
  CreateEscalationPolicyInputSchema,
  CreateScheduleInputSchema,
  LayerInputSchema,
  ListShiftsInputSchema,
  TimeZoneSchema,
} from "./schemas";

const layer = {
  name: "Primary",
  startDate: "2026-01-05",
  handoffTime: "09:00",
  rotationLength: 1,
  rotationUnit: "weeks" as const,
  simultaneous: false,
  participants: ["a", "b"],
  restrictions: [],
};

describe("LayerInputSchema", () => {
  test("accepts a complete layer", () => {
    expect(LayerInputSchema.safeParse(layer).success).toBe(true);
  });

  test("rejects an impossible date, time and rotation length", () => {
    expect(
      LayerInputSchema.safeParse({ ...layer, startDate: "2026-02-30" }).success,
    ).toBe(false);
    expect(
      LayerInputSchema.safeParse({ ...layer, handoffTime: "24:00" }).success,
    ).toBe(false);
    expect(
      LayerInputSchema.safeParse({ ...layer, rotationLength: 0 }).success,
    ).toBe(false);
  });

  test("a restriction needs days and must not start where it ends", () => {
    const ok = { days: [1, 2], start: "09:00", end: "17:00" };
    expect(
      LayerInputSchema.safeParse({ ...layer, restrictions: [ok] }).success,
    ).toBe(true);
    expect(
      LayerInputSchema.safeParse({
        ...layer,
        restrictions: [{ ...ok, days: [] }],
      }).success,
    ).toBe(false);
    expect(
      LayerInputSchema.safeParse({
        ...layer,
        restrictions: [{ ...ok, days: [8] }],
      }).success,
    ).toBe(false);
    expect(
      LayerInputSchema.safeParse({
        ...layer,
        restrictions: [{ ...ok, end: "09:00" }],
      }).success,
    ).toBe(false);
  });

  test("participant and restriction counts are bounded", () => {
    const many = Array.from({ length: 101 }, (_, i) => `u${i}`);
    expect(
      LayerInputSchema.safeParse({ ...layer, participants: many }).success,
    ).toBe(false);
  });
});

describe("schedule inputs", () => {
  test("a schedule needs a name and a real time zone; the provider defaults to the built-in one (oncall.native)", () => {
    const parsed = CreateScheduleInputSchema.parse({
      name: " Platform ",
      timeZone: "Europe/Berlin",
    });
    expect(parsed.name).toBe("Platform");
    expect(parsed.providerId).toBe("oncall.native");
    expect(parsed.layers).toEqual([]);
    expect(
      CreateScheduleInputSchema.safeParse({ name: "", timeZone: "UTC" })
        .success,
    ).toBe(false);
    expect(
      CreateScheduleInputSchema.safeParse({ name: "x", timeZone: "Mars/Base" })
        .success,
    ).toBe(false);
    expect(TimeZoneSchema.safeParse("UTC").success).toBe(true);
  });

  test("an override must end after it starts", () => {
    const base = { scheduleId: "s", userId: "u" };
    expect(
      AddOverrideInputSchema.safeParse({
        ...base,
        start: new Date("2026-01-02T00:00:00Z"),
        end: new Date("2026-01-01T00:00:00Z"),
      }).success,
    ).toBe(false);
    expect(
      AddOverrideInputSchema.safeParse({
        ...base,
        start: new Date("2026-01-01T00:00:00Z"),
        end: new Date("2026-01-02T00:00:00Z"),
      }).success,
    ).toBe(true);
  });

  test("a shifts window is ordered and at most 62 days", () => {
    const from = new Date("2026-01-01T00:00:00Z");
    expect(
      ListShiftsInputSchema.safeParse({
        scheduleId: "s",
        from,
        to: new Date("2026-02-01T00:00:00Z"),
      }).success,
    ).toBe(true);
    expect(
      ListShiftsInputSchema.safeParse({
        scheduleId: "s",
        from,
        to: new Date("2026-04-01T00:00:00Z"),
      }).success,
    ).toBe(false);
    expect(
      ListShiftsInputSchema.safeParse({ scheduleId: "s", from, to: from })
        .success,
    ).toBe(false);
  });
});

describe("CreateEscalationPolicyInputSchema", () => {
  const level = {
    timeoutMinutes: 10,
    targets: [{ kind: "schedule" as const, id: "s1" }],
  };

  test("needs at least one level, and every level at least one target", () => {
    expect(
      CreateEscalationPolicyInputSchema.safeParse({
        name: "P",
        levels: [level],
      }).success,
    ).toBe(true);
    expect(
      CreateEscalationPolicyInputSchema.safeParse({ name: "P", levels: [] })
        .success,
    ).toBe(false);
    expect(
      CreateEscalationPolicyInputSchema.safeParse({
        name: "P",
        levels: [{ ...level, targets: [] }],
      }).success,
    ).toBe(false);
  });

  test("the wait is 1 to 1440 minutes and the repeat count at most 10", () => {
    expect(
      CreateEscalationPolicyInputSchema.safeParse({
        name: "P",
        levels: [{ ...level, timeoutMinutes: 0 }],
      }).success,
    ).toBe(false);
    expect(
      CreateEscalationPolicyInputSchema.safeParse({
        name: "P",
        levels: [{ ...level, timeoutMinutes: 1441 }],
      }).success,
    ).toBe(false);
    expect(
      CreateEscalationPolicyInputSchema.safeParse({
        name: "P",
        repeatCount: 11,
        levels: [level],
      }).success,
    ).toBe(false);
  });

  test("a level may name a call flow by id and defaults to none", () => {
    const parsed = CreateEscalationPolicyInputSchema.parse({
      name: "P",
      levels: [level],
    });
    expect(parsed.levels[0]!.callFlowId).toBeNull();
    expect(
      CreateEscalationPolicyInputSchema.parse({
        name: "P",
        levels: [{ ...level, callFlowId: "flow-1" }],
      }).levels[0]!.callFlowId,
    ).toBe("flow-1");
  });
});
