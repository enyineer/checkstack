import { describe, expect, it } from "bun:test";
import type { Announcement } from "@checkstack/announcement-common";
import {
  announcementsWidgetReader,
  buildAnnouncementsFrame,
} from "./dashboard-snapshot-readers";
import type { DashboardWidgetSnapshotReadArgs } from "@checkstack/dashboards-backend-api";

function announcement(overrides: Partial<Announcement>): Announcement {
  return {
    id: "a",
    title: "Planned upgrade",
    message: "Tonight at 22:00.",
    severity: "info",
    visibility: "all",
    displayMode: "dashboard",
    active: true,
    createdBy: "u",
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...overrides,
  };
}

const NOW = new Date("2026-06-01T12:00:00Z");

describe("buildAnnouncementsFrame", () => {
  it("serves what the creator sees: visible to everyone AND to signed-in users", () => {
    const frame = buildAnnouncementsFrame({
      now: NOW,
      announcements: [
        announcement({ id: "1", title: "Public", displayMode: "both" }),
        announcement({
          id: "2",
          title: "Members only",
          visibility: "authenticated",
        }),
        announcement({ id: "3", title: "Banner only", displayMode: "banner" }),
      ],
    });
    expect(frame.rows.map((r) => r.title)).toEqual(["Public", "Members only"]);
  });

  it("applies the active flag and the schedule window", () => {
    const frame = buildAnnouncementsFrame({
      now: NOW,
      announcements: [
        announcement({ id: "1", title: "Live" }),
        announcement({ id: "2", title: "Inactive", active: false }),
        announcement({
          id: "3",
          title: "Future",
          startsAt: new Date("2026-07-01T00:00:00Z"),
        }),
        announcement({
          id: "4",
          title: "Expired",
          expiresAt: new Date("2026-05-01T00:00:00Z"),
        }),
      ],
    });
    expect(frame.rows.map((r) => r.title)).toEqual(["Live"]);
  });

  it("serves only title, severity and message, like the in-app card", () => {
    const frame = buildAnnouncementsFrame({
      now: NOW,
      announcements: [announcement({ createdBy: "SECRET-AUTHOR-ID" })],
    });
    expect(Object.keys(frame.rows[0] ?? {}).toSorted()).toEqual([
      "message",
      "severity",
      "title",
    ]);
    expect(JSON.stringify(frame)).not.toContain("SECRET-AUTHOR-ID");
    // The word, not the stored "info" (fin/12).
    expect(frame.rows[0]?.severity).toBe("Info");
  });
});

describe("announcementsWidgetReader", () => {
  it("reads through the trusted client and returns a table", async () => {
    const result = await announcementsWidgetReader.read({
      widgetId: "announcement.dashboard.cards",
      timeRange: { from: new Date(0), to: new Date(1) },
      readableSystemIds: async (ids) => [...ids],
      gate: async ({ ids }) => [...ids],
      readIssues: async () => [],
      rpcClient: {
        forPlugin: () => ({
          listAllAnnouncements: async () => ({
            announcements: [announcement({})],
          }),
        }),
      } as unknown as DashboardWidgetSnapshotReadArgs["rpcClient"],
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.visualization).toBe("dashboards.table");
  });
});
