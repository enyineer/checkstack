import { describe, expect, test } from "bun:test";
import {
  getAnnouncementStatus,
  statusToKind,
  tallyStatuses,
  STATUS_BUCKETS,
  announcementSeverityRank,
  announcementStatusRank,
} from "./announcementStatus.logic";

const NOW = new Date("2026-06-20T12:00:00Z");
const PAST = new Date("2026-06-19T12:00:00Z");
const FUTURE = new Date("2026-06-21T12:00:00Z");

describe("getAnnouncementStatus", () => {
  test("inactive when active flag is false, regardless of window", () => {
    expect(
      getAnnouncementStatus(
        { active: false, startsAt: null, expiresAt: null },
        NOW,
      ),
    ).toBe("inactive");
    expect(
      getAnnouncementStatus(
        { active: false, startsAt: FUTURE, expiresAt: PAST },
        NOW,
      ),
    ).toBe("inactive");
  });

  test("scheduled when startsAt is in the future", () => {
    expect(
      getAnnouncementStatus(
        { active: true, startsAt: FUTURE, expiresAt: null },
        NOW,
      ),
    ).toBe("scheduled");
  });

  test("expired when expiresAt is at or before now", () => {
    expect(
      getAnnouncementStatus(
        { active: true, startsAt: null, expiresAt: PAST },
        NOW,
      ),
    ).toBe("expired");
    expect(
      getAnnouncementStatus(
        { active: true, startsAt: null, expiresAt: NOW },
        NOW,
      ),
    ).toBe("expired");
  });

  test("scheduled takes precedence over expired", () => {
    expect(
      getAnnouncementStatus(
        { active: true, startsAt: FUTURE, expiresAt: PAST },
        NOW,
      ),
    ).toBe("scheduled");
  });

  test("active when within window or no window", () => {
    expect(
      getAnnouncementStatus(
        { active: true, startsAt: null, expiresAt: null },
        NOW,
      ),
    ).toBe("active");
    expect(
      getAnnouncementStatus(
        { active: true, startsAt: PAST, expiresAt: FUTURE },
        NOW,
      ),
    ).toBe("active");
  });
});

describe("statusToKind", () => {
  test("active is up", () => {
    expect(statusToKind("active")).toBe("up");
  });

  test("inactive is paused: deliberately switched off", () => {
    expect(statusToKind("inactive")).toBe("paused");
  });

  test("scheduled and expired are neutral lifecycle words", () => {
    // Neither is a fault: scheduled must never read as degraded (amber) and
    // expired is inert. They are told apart by their labels alone.
    expect(statusToKind("scheduled")).toBe("neutral");
    expect(statusToKind("expired")).toBe("neutral");
  });

  test("every bucket in the stat strip resolves to a status", () => {
    for (const { status } of STATUS_BUCKETS) {
      expect(statusToKind(status)).toBeDefined();
    }
  });
});

describe("sort ranks", () => {
  test("severity sorts by impact, not alphabetically", () => {
    const byRank = (["info", "warning", "critical"] as const)
      .toSorted((a, b) => announcementSeverityRank[a] - announcementSeverityRank[b]);
    expect(byRank).toEqual(["critical", "warning", "info"]);
  });

  test("status sorts by lifecycle, matching the stat strip's bucket order", () => {
    const byRank = (["inactive", "expired", "scheduled", "active"] as const)
      .toSorted((a, b) => announcementStatusRank[a] - announcementStatusRank[b]);
    expect(byRank).toEqual(STATUS_BUCKETS.map((b) => b.status));
  });

  test("every status and severity has a rank (no undefined sort key)", () => {
    for (const { status } of STATUS_BUCKETS) {
      expect(announcementStatusRank[status]).toBeNumber();
    }
    for (const severity of ["info", "warning", "critical"] as const) {
      expect(announcementSeverityRank[severity]).toBeNumber();
    }
  });
});

describe("tallyStatuses", () => {
  test("returns every bucket even when empty", () => {
    expect(tallyStatuses([], NOW)).toEqual({
      active: 0,
      scheduled: 0,
      expired: 0,
      inactive: 0,
    });
  });

  test("counts each announcement into its bucket", () => {
    const counts = tallyStatuses(
      [
        { active: true, startsAt: null, expiresAt: null },
        { active: true, startsAt: PAST, expiresAt: FUTURE },
        { active: true, startsAt: FUTURE, expiresAt: null },
        { active: true, startsAt: null, expiresAt: PAST },
        { active: false, startsAt: null, expiresAt: null },
      ],
      NOW,
    );
    expect(counts).toEqual({
      active: 2,
      scheduled: 1,
      expired: 1,
      inactive: 1,
    });
  });
});
