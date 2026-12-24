import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { act } from "@testing-library/react";
import {
  adminPersona,
  cleanup,
  expectNoDuplicateActions,
  mockApi,
  provideApi,
  renderPlugin,
} from "@checkstack/test-utils-frontend";
import { authApiRef, defaultAuthApi } from "@checkstack/auth-frontend/api";
import { AnnouncementApi, type Announcement } from "@checkstack/announcement-common";
import { ANNOUNCEMENT_FIELD_LABELS } from "../components/announcementFacets";
import { AnnouncementManagePage } from "./AnnouncementManagePage";

afterEach(() => cleanup());

const announcement: Announcement = {
  id: "a-1",
  title: "Planned upgrade",
  message: "We upgrade on Friday.",
  severity: "info",
  visibility: "all",
  displayMode: "banner",
  active: true,
  createdBy: "u-1",
  createdAt: new Date("2026-06-01T00:00:00Z"),
  updatedAt: new Date("2026-06-01T00:00:00Z"),
};

describe("Settings > Announcements", () => {
  it("offers the create button once while the list is empty", async () => {
    const view = await renderPlugin({
      ui: <AnnouncementManagePage />,
      as: adminPersona(),
      overrides: [
        provideApi(authApiRef, {
          ...defaultAuthApi,
          useSession: () => ({ isPending: false }),
        }),
      ],
      apis: [
        mockApi(AnnouncementApi, {
          listAllAnnouncements: async () => ({ announcements: [] }),
          reorderAnnouncements: async () => ({ success: true }),
        }),
      ],
    });
    await view.findByText("No announcements yet");
    expect(view.getAllByRole("button", { name: /New announcement/ })).toHaveLength(1);
    expectNoDuplicateActions(view.container);
  });

  it("keeps one hook order from loading through empty to a filled list", async () => {
    // Regression (UX critic M20): "React has detected a change in the order
    // of Hooks" when the page went from loading to data.
    const errors = spyOn(console, "error");
    let list: Announcement[] = [];
    const view = await renderPlugin({
      ui: <AnnouncementManagePage />,
      overrides: [
        provideApi(authApiRef, {
          ...defaultAuthApi,
          useSession: () => ({ isPending: false }),
        }),
      ],
      apis: [
        mockApi(AnnouncementApi, {
          listAllAnnouncements: async () => ({ announcements: list }),
          reorderAnnouncements: async () => ({ success: true }),
        }),
      ],
    });
    expect(await view.findByText("No announcements yet")).toBeTruthy();
    list = [announcement];
    // Refetch (the page's own path after a save) flips empty -> list.
    await act(async () => {
      await view.refetchAll();
    });
    expect((await view.findAllByText("Planned upgrade")).length).toBeGreaterThan(0);
    const hookOrder = errors.mock.calls.filter((call) =>
      String(call[0]).includes("order of Hooks"),
    );
    errors.mockRestore();
    expect(hookOrder).toEqual([]);
  });

  it("shows the created time through the shared formatter (a <time> element carrying the ISO instant)", async () => {
    // Regression: the page formatted createdAt with date-fns in the browser's
    // zone, ignoring the user's configured time zone. DateTimeText renders a
    // <time datetime> whose tooltip comes from the shared formatters.
    const view = await renderPlugin({
      ui: <AnnouncementManagePage />,
      overrides: [
        provideApi(authApiRef, {
          ...defaultAuthApi,
          useSession: () => ({ isPending: false }),
        }),
      ],
      apis: [
        mockApi(AnnouncementApi, {
          listAllAnnouncements: async () => ({ announcements: [announcement] }),
          reorderAnnouncements: async () => ({ success: true }),
        }),
      ],
    });
    await view.findAllByText("Planned upgrade");
    expect(view.container.textContent).toContain("Any audience");
    const stamps = [...view.container.querySelectorAll("time")];
    expect(stamps.length).toBeGreaterThan(0);
    expect(stamps[0]?.getAttribute("datetime")).toBe("2026-06-01T00:00:00.000Z");
    expect(stamps[0]?.getAttribute("title")).toBeTruthy();
  });

  it("offers edit, the row menu and the reorder arrows for each announcement", async () => {
    const view = await renderPlugin({
      ui: <AnnouncementManagePage />,
      overrides: [
        provideApi(authApiRef, {
          ...defaultAuthApi,
          useSession: () => ({ isPending: false }),
        }),
      ],
      apis: [
        mockApi(AnnouncementApi, {
          listAllAnnouncements: async () => ({ announcements: [announcement] }),
          reorderAnnouncements: async () => ({ success: true }),
        }),
      ],
    });
    await view.findAllByText("Planned upgrade");
    expect(view.getAllByRole("link", { name: "Edit Planned upgrade" }).length).toBeGreaterThan(0);
    expect(
      view.getAllByRole("button", { name: "More actions for Planned upgrade" }).length,
    ).toBeGreaterThan(0);
    expect(view.getAllByRole("button", { name: "Move up" }).length).toBeGreaterThan(0);
    expect(view.getAllByRole("button", { name: "Move down" }).length).toBeGreaterThan(0);
  });

  it("uses the words of the editor for its columns, and plain words for the status", async () => {
    const view = await renderPlugin({
      ui: <AnnouncementManagePage />,
      overrides: [
        provideApi(authApiRef, {
          ...defaultAuthApi,
          useSession: () => ({ isPending: false }),
        }),
      ],
      apis: [
        mockApi(AnnouncementApi, {
          listAllAnnouncements: async () => ({
            announcements: [announcement, { ...announcement, id: "a-2", title: "Old news", active: false }],
          }),
          reorderAnnouncements: async () => ({ success: true }),
        }),
      ],
    });
    await view.findAllByText("Old news");
    for (const label of Object.values(ANNOUNCEMENT_FIELD_LABELS)) {
      expect(view.getAllByRole("columnheader", { name: new RegExp(label) })).toHaveLength(1);
    }
    expect(view.getAllByText("Showing now").length).toBeGreaterThan(0);
    expect(view.container.textContent).not.toMatch(/Inactive|Expired|dashboard/i);
  });
});
