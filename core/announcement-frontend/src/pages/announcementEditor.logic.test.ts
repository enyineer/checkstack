import { formatDateTime } from "@checkstack/ui";
import { describe, expect, test } from "bun:test";
import type { Announcement } from "@checkstack/announcement-common";
import {
  ANNOUNCEMENT_SECTIONS,
  announcementDraft,
  announcementDraftDirty,
  announcementIssues,
  announcementPayload,
  announcementUpdatePayload,
  draftStatus,
  messageSummary,
  parseLocalTime,
  placementSummary,
  scheduleSummary,
} from "./announcementEditor.logic";

const announcement: Announcement = {
  id: "a-1",
  title: "Planned upgrade",
  message: "We upgrade on Friday.",
  severity: "warning",
  visibility: "authenticated",
  displayMode: "banner",
  active: true,
  startsAt: new Date(2027, 0, 3, 9, 0),
  expiresAt: new Date(2027, 0, 4, 18, 0),
  createdBy: "u-1",
  createdAt: new Date("2026-06-01T00:00:00Z"),
  updatedAt: new Date("2026-06-01T00:00:00Z"),
};

const valid = {
  ...announcementDraft({}),
  title: "Planned upgrade",
  message: "We upgrade on Friday.",
};

describe("announcementDraft", () => {
  test("a new announcement shows right away, to everyone, in the banner and on Home", () => {
    expect(announcementDraft({})).toEqual({
      title: "",
      message: "",
      severity: "info",
      visibility: "all",
      displayMode: "both",
      active: true,
      startsAt: "",
      expiresAt: "",
    });
  });

  test("an existing announcement seeds every field, times as local input values", () => {
    expect(announcementDraft({ announcement })).toMatchObject({
      title: "Planned upgrade",
      severity: "warning",
      visibility: "authenticated",
      displayMode: "banner",
      startsAt: "2027-01-03T09:00",
      expiresAt: "2027-01-04T18:00",
    });
  });
});

describe("ANNOUNCEMENT_SECTIONS", () => {
  test("what to say, where, when, then the preview", () => {
    expect(ANNOUNCEMENT_SECTIONS.map((section) => section.id)).toEqual([
      "message",
      "placement",
      "schedule",
      "preview",
    ]);
  });
});

describe("announcementIssues", () => {
  test("an empty draft needs a title and a message, anchored on each field", () => {
    expect(announcementIssues({ draft: announcementDraft({}) })).toEqual([
      { section: "message", anchor: "ann-title", message: "Enter a title." },
      { section: "message", anchor: "ann-message", message: "Enter a message." },
    ]);
  });

  test("a whitespace-only title or message is still missing", () => {
    expect(
      announcementIssues({ draft: { ...valid, title: "   ", message: "\n" } }).map((issue) => issue.anchor),
    ).toEqual(["ann-title", "ann-message"]);
  });

  test("a valid draft has no blockers", () => {
    expect(announcementIssues({ draft: valid })).toEqual([]);
  });

  test("too long a title or message is blocked with the limit", () => {
    const issues = announcementIssues({
      draft: { ...valid, title: "x".repeat(201), message: "y".repeat(5001) },
    });
    expect(issues.map((issue) => issue.message)).toEqual([
      "Shorten the title to 200 characters.",
      "Shorten the message to 5000 characters.",
    ]);
  });

  test("an end at or before the start is blocked on the end field", () => {
    expect(
      announcementIssues({
        draft: { ...valid, startsAt: "2027-01-04T10:00", expiresAt: "2027-01-04T10:00" },
      }),
    ).toEqual([
      { section: "schedule", anchor: "ann-expires", message: "End the announcement after it starts." },
    ]);
  });

  test("editing: clearing a saved time is allowed and sends null to remove it", () => {
    const saved = announcementDraft({ announcement });
    const cleared = { ...saved, startsAt: "", expiresAt: "" };
    expect(announcementIssues({ draft: cleared })).toEqual([]);
    const update = announcementUpdatePayload({ draft: cleared });
    expect(update.startsAt).toBeNull();
    expect(update.expiresAt).toBeNull();
    // Creating, an empty time simply means none (omitted).
    expect(announcementIssues({ draft: valid })).toEqual([]);
    expect(announcementPayload({ draft: valid }).startsAt).toBeUndefined();
  });

  test("an unparseable time is blocked", () => {
    expect(
      announcementIssues({ draft: { ...valid, startsAt: "soon" } }).map((issue) => issue.message),
    ).toEqual(["Enter a valid start time."]);
  });
});

describe("announcementPayload", () => {
  test("trims the title and turns times into dates (empty = none)", () => {
    expect(
      announcementPayload({ draft: { ...valid, title: "  Hi  ", startsAt: "2027-01-03T09:00" } }),
    ).toEqual({
      title: "Hi",
      message: "We upgrade on Friday.",
      severity: "info",
      visibility: "all",
      displayMode: "both",
      active: true,
      startsAt: new Date(2027, 0, 3, 9, 0),
      expiresAt: undefined,
    });
  });

  test("parseLocalTime ignores empty and invalid values", () => {
    expect(parseLocalTime("")).toBeUndefined();
    expect(parseLocalTime("nope")).toBeUndefined();
  });
});

describe("announcementDraftDirty", () => {
  test("compares every field", () => {
    const baseline = announcementDraft({ announcement });
    expect(announcementDraftDirty({ draft: baseline, baseline })).toBe(false);
    expect(announcementDraftDirty({ draft: { ...baseline, active: false }, baseline })).toBe(true);
  });
});

describe("summaries", () => {
  const now = new Date(2027, 0, 1, 12, 0);

  test("messageSummary leads with the severity", () => {
    expect(messageSummary({ draft: { ...valid, severity: "critical" } })).toBe("Critical: Planned upgrade");
    expect(messageSummary({ draft: announcementDraft({}) })).toBe("No title yet");
  });

  test("placementSummary names where and for whom", () => {
    expect(placementSummary({ draft: valid })).toBe("Banner and Home, for everyone");
    expect(placementSummary({ draft: announcementDraft({ announcement }) })).toBe(
      "Banner only, for signed-in users",
    );
  });

  test("scheduleSummary says when it shows", () => {
    expect(scheduleSummary({ draft: valid, now })).toBe("Shows right away until you remove it");
    expect(scheduleSummary({ draft: announcementDraft({ announcement }), now })).toBe(
      `Shows from ${formatDateTime(announcement.startsAt)} until ${formatDateTime(announcement.expiresAt)}`,
    );
    expect(scheduleSummary({ draft: { ...valid, active: false }, now })).toBe(
      "Turned off: nobody sees it until you turn it on",
    );
    expect(scheduleSummary({ draft: { ...valid, expiresAt: "2026-12-31T10:00" }, now })).toBe(
      `Ended ${formatDateTime(new Date("2026-12-31T10:00"))}: nobody sees it`,
    );
  });

  test("draftStatus is the lifecycle the list will show", () => {
    expect(draftStatus({ draft: valid, now })).toBe("active");
    expect(draftStatus({ draft: announcementDraft({ announcement }), now })).toBe("scheduled");
    expect(draftStatus({ draft: { ...valid, active: false }, now })).toBe("inactive");
  });
});
