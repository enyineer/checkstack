import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, mockApi, renderPlugin, userPersona } from "@checkstack/test-utils-frontend";
import { AnnouncementApi, type Announcement } from "@checkstack/announcement-common";
import { AnnouncementBanner } from "./AnnouncementBanner";

afterEach(() => cleanup());

const created = new Date("2026-01-01T10:00:00Z");

function announcement({ id, title }: { id: string; title: string }): Announcement {
  return {
    id,
    title,
    message: `Details about ${title}`,
    severity: "info",
    visibility: "all",
    displayMode: "banner",
    active: true,
    createdBy: "admin",
    createdAt: created,
    updatedAt: created,
  };
}

describe("AnnouncementBanner", () => {
  it("names each banner's controls after its announcement", async () => {
    const view = await renderPlugin({
      ui: <AnnouncementBanner />,
      as: userPersona({ rules: [] }),
      apis: [
        mockApi(AnnouncementApi, {
          getActiveAnnouncements: async () => ({
            announcements: [
              announcement({ id: "a-1", title: "Planned downtime" }),
              announcement({ id: "a-2", title: "New region" }),
            ],
          }),
          dismissAnnouncement: async () => {},
        }),
      ],
    });

    const details = await view.findByRole("button", { name: "Details of Planned downtime" });
    expect(view.getByRole("button", { name: "Details of New region" })).toBeTruthy();
    expect(view.getByRole("button", { name: "Dismiss Planned downtime" })).toBeTruthy();
    expect(view.getByRole("button", { name: "Dismiss New region" })).toBeTruthy();

    expect(details.getAttribute("aria-expanded")).toBe("false");
    details.click();
    expect(await view.findByText("Details about Planned downtime")).toBeTruthy();
    expect(details.getAttribute("aria-expanded")).toBe("true");
    expect(view.queryByText("Details about New region")).toBeNull();
  });
});
