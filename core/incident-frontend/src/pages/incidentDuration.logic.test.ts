import { describe, expect, it } from "bun:test";
import { incidentDuration, incidentResolvedAt } from "./incidentDuration.logic";

const created = new Date("2026-12-21T10:00:00Z");

describe("incidentResolvedAt", () => {
  it("is undefined while the incident is active", () => {
    expect(
      incidentResolvedAt({ status: "investigating", updatedAt: created, updates: [] }),
    ).toBeUndefined();
  });
  it("uses the resolving update, newest first, else the last change", () => {
    const at = new Date("2026-12-21T10:37:00Z");
    expect(
      incidentResolvedAt({
        status: "resolved",
        updatedAt: new Date("2026-12-21T12:00:00Z"),
        updates: [{ statusChange: "resolved", createdAt: at }],
      }),
    ).toEqual(at);
    const changed = new Date("2026-12-21T11:00:00Z");
    expect(
      incidentResolvedAt({ status: "resolved", updatedAt: changed, updates: [] }),
    ).toEqual(changed);
  });
});

describe("incidentDuration", () => {
  it("a resolved incident keeps its length however late you look", () => {
    const resolvedAt = new Date("2026-12-21T10:37:00Z");
    const early = incidentDuration({ createdAt: created, resolvedAt, now: new Date("2026-12-21T11:00:00Z") });
    const late = incidentDuration({ createdAt: created, resolvedAt, now: new Date("2026-12-30T11:00:00Z") });
    expect(early).toEqual(late);
    expect(early.ended).toBe(true);
    expect(early.text).toBe("37 minutes");
  });
  it("an active incident runs to now", () => {
    const out = incidentDuration({ createdAt: created, resolvedAt: undefined, now: new Date("2026-12-21T12:30:00Z") });
    expect(out.ended).toBe(false);
    expect(out.text).toBe("2 h 30 min");
  });
});
