import { describe, expect, it } from "bun:test";
import { deriveWindowHero } from "./maintenanceWindowHero.logic";

const start = "2026-06-20T10:00:00.000Z";
const end = "2026-06-20T12:00:00.000Z";

describe("deriveWindowHero", () => {
  it("shows window length for scheduled windows", () => {
    const hero = deriveWindowHero({
      startAt: start,
      endAt: end,
      status: "scheduled",
      now: new Date(),
    });
    expect(hero).toEqual({ value: "2 h", label: "Window length" });
  });

  it("shows window length for completed windows", () => {
    const hero = deriveWindowHero({
      startAt: start,
      endAt: end,
      status: "completed",
      now: new Date(),
    });
    expect(hero.label).toBe("Window length");
    expect(hero.value).toBe("2 h");
  });

  it("shows live remaining time while in progress", () => {
    const now = new Date("2026-06-20T11:30:00.000Z");
    const hero = deriveWindowHero({
      startAt: start,
      endAt: end,
      status: "in_progress",
      now,
    });
    expect(hero).toEqual({ value: "30 min", label: "Time remaining" });
  });

  it("clamps remaining time to zero when the window has elapsed", () => {
    const now = new Date("2026-06-20T13:00:00.000Z");
    const hero = deriveWindowHero({
      startAt: start,
      endAt: end,
      status: "in_progress",
      now,
    });
    expect(hero).toEqual({ value: "0 min", label: "Time remaining" });
  });
});
