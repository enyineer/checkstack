import { describe, expect, it } from "bun:test";
import type { Announcement } from "@checkstack/announcement-common";
import {
  announcementsWidgetReader,
  buildAnnouncementsFrame,
} from "./dashboard-snapshot-readers";
import type { DashboardWidgetSnapshotReadArgs } from "@checkstack/dashboards-backend";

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

describe("buildAnnouncementsFrame", () => {
  it("serves dashboard announcements visible to everyone", () => {
    const frame = buildAnnouncementsFrame({
      announcements: [
        announcement({ id: "1", title: "Shown", displayMode: "both" }),
        announcement({ id: "2", title: "Banner only", displayMode: "banner" }),
        announcement({
          id: "3",
          title: "Members only",
          visibility: "authenticated",
        }),
      ],
    });
    expect(frame.rows.map((r) => r.title)).toEqual(["Shown"]);
  });
});

describe("announcementsWidgetReader", () => {
  it("reads through the trusted client and returns a table", async () => {
    const result = await announcementsWidgetReader.read({
      widgetId: "announcement.dashboard.cards",
      timeRange: { from: new Date(0), to: new Date(1) },
      readableSystemIds: async (ids) => [...ids],
      gate: async ({ ids }) => [...ids],
      rpcClient: {
        forPlugin: () => ({
          getActiveAnnouncements: async () => ({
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
