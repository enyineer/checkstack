import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  guestPersona,
  mockApi,
  renderPlugin,
} from "@checkstack/test-utils-frontend";
import { AnnouncementApi, type Announcement } from "@checkstack/announcement-common";
import { DashboardAnnouncements } from "./DashboardAnnouncements";

afterEach(() => cleanup());

const created = new Date("2026-01-01T10:00:00Z");

const announcement: Announcement = {
  id: "a-1",
  title: "Planned downtime",
  message: "We upgrade on Friday.",
  severity: "critical",
  visibility: "all",
  displayMode: "dashboard",
  active: true,
  createdBy: "admin",
  createdAt: created,
  updatedAt: created,
};

describe("DashboardAnnouncements (Home cards)", () => {
  it("shows the cards from a ready read", async () => {
    const view = await renderPlugin({
      ui: <DashboardAnnouncements />,
      apis: [
        mockApi(AnnouncementApi, {
          getActiveAnnouncements: async () => ({ announcements: [announcement] }),
        }),
      ],
    });
    expect(await view.findByText("Planned downtime")).toBeTruthy();
  });

  it("folds to its header while Home is red, and says nothing when there are none", async () => {
    const view = await renderPlugin({
      ui: <DashboardAnnouncements collapsed onCollapsedChange={() => {}} />,
      apis: [
        mockApi(AnnouncementApi, {
          getActiveAnnouncements: async () => ({ announcements: [announcement] }),
        }),
      ],
    });
    const toggle = await view.findByRole("button", { name: "Announcements" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(view.getByText("1 active")).toBeTruthy();
    expect(view.queryByText("Planned downtime")).toBeNull();
  });

  it("says the announcements could not be loaded instead of showing none", async () => {
    const view = await renderPlugin({
      ui: <DashboardAnnouncements />,
      apis: [
        mockApi(AnnouncementApi, {
          getActiveAnnouncements: async () => {
            throw new Error("backend down");
          },
        }),
      ],
    });
    expect(await view.findByText(/^Could not load the announcements\./)).toBeTruthy();
  });

  it("renders nothing for a ready empty list", async () => {
    const view = await renderPlugin({
      ui: <DashboardAnnouncements />,
      as: guestPersona(),
      apis: [
        mockApi(AnnouncementApi, {
          getActiveAnnouncements: async () => ({ announcements: [] }),
        }),
      ],
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(view.calls.map((call) => call.procedure)).toEqual(["getActiveAnnouncements"]);
    expect(view.container.textContent).toBe("");
  });
});
