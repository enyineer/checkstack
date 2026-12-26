import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, fireEvent, waitFor } from "@testing-library/react";
import {
  cleanup,
  mockApi,
  provideApi,
  renderPlugin,
} from "@checkstack/test-utils-frontend";
import { authApiRef, defaultAuthApi } from "@checkstack/auth-frontend/api";
import {
  AnnouncementApi,
  announcementRoutes,
  type Announcement,
} from "@checkstack/announcement-common";
import { resolvePluginRoutes } from "@checkstack/frontend-api";
import plugin from "../index";
import { ANNOUNCEMENT_FIELD_LABELS } from "../components/announcementFacets";
import { ANNOUNCEMENT_FIELD_IDS } from "./announcementEditor.logic";

/** The plugin with its settings sub-routes resolved, as the shell mounts them. */
const announcementPlugin = {
  ...plugin,
  routes: resolvePluginRoutes({ plugin, plugins: [plugin] }),
};

afterEach(() => cleanup());

/**
 * Type into a controlled input. Under Bun, react-dom is evaluated before the
 * test setup registers happy-dom, so React sees the change on keyup: focus
 * first and finish with a keyup (as in CreateUserDialog.test).
 */
function typeInto({ element, value }: { element: HTMLElement; value: string }): void {
  act(() => {
    element.focus();
    fireEvent.focusIn(element);
  });
  fireEvent.change(element, { target: { value } });
  fireEvent.keyUp(element);
}

const announcement: Announcement = {
  id: "a-1",
  title: "Planned upgrade",
  message: "We upgrade on Friday.",
  severity: "warning",
  visibility: "all",
  displayMode: "banner",
  active: true,
  createdBy: "u-1",
  createdAt: new Date("2026-06-01T00:00:00Z"),
  updatedAt: new Date("2026-06-01T00:00:00Z"),
};

const session = provideApi(authApiRef, {
  ...defaultAuthApi,
  useSession: () => ({ isPending: false }),
});

function apis({
  created,
  updated,
}: {
  created?: unknown[];
  updated?: unknown[];
} = {}) {
  return [
    mockApi(AnnouncementApi, {
      listAllAnnouncements: async () => ({ announcements: [announcement] }),
      getActiveAnnouncements: async () => ({ announcements: [] }),
      createAnnouncement: async (input) => {
        created?.push(input);
        return { ...announcement, id: "a-2" };
      },
      updateAnnouncement: async (input) => {
        updated?.push(input);
        return announcement;
      },
    }),
  ];
}

describe("Announcement editor page", () => {
  it("renders the create editor: sections in decision order and a live preview", async () => {
    const view = await renderPlugin({
      plugin: announcementPlugin,
      route: announcementRoutes.routes.create,
      overrides: [session],
      apis: apis(),
    });
    expect(
      await view.findByRole("heading", { name: "New announcement", level: 1 }),
    ).toBeTruthy();
    expect(
      view.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(["Message", "Where it shows", "Schedule", "Preview"]);
    // Default placement is banner and Home: both previews show.
    expect(view.getByText("Banner above every page")).toBeTruthy();
    expect(view.getByText("Card on Home")).toBeTruthy();
  });

  it("Save with an empty draft lists what to fix and does not create", async () => {
    const created: unknown[] = [];
    const view = await renderPlugin({
      plugin: announcementPlugin,
      route: announcementRoutes.routes.create,
      overrides: [session],
      apis: apis({ created }),
    });
    const save = await view.findByRole("button", { name: "Create announcement" });
    const title = document.getElementById(ANNOUNCEMENT_FIELD_IDS.title);
    const message = document.getElementById(ANNOUNCEMENT_FIELD_IDS.message);
    // Nothing is red before the first attempt.
    expect(title?.getAttribute("aria-invalid")).not.toBe("true");
    await act(async () => {
      fireEvent.click(save);
    });
    expect(view.getByRole("button", { name: "Enter a title" })).toBeTruthy();
    expect(view.getByRole("button", { name: "Enter a message" })).toBeTruthy();
    expect(created).toEqual([]);
    // Every field a message leads to says so itself, with the reason under it.
    for (const field of [title, message]) {
      expect(field?.getAttribute("aria-invalid")).toBe("true");
      const reason = document.getElementById(field?.getAttribute("aria-describedby") ?? "");
      expect(reason?.textContent).toMatch(/^Enter a (title|message)\.$/);
    }
  });

  it("calls its choices what the list calls them", async () => {
    const view = await renderPlugin({
      plugin: announcementPlugin,
      route: announcementRoutes.routes.create,
      overrides: [session],
      apis: apis(),
    });
    await view.findByRole("heading", { name: "New announcement", level: 1 });
    for (const label of Object.values(ANNOUNCEMENT_FIELD_LABELS)) {
      expect(view.getByRole("radiogroup", { name: label })).toBeTruthy();
    }
  });

  it("creates a valid announcement and returns to the list", async () => {
    const created: unknown[] = [];
    const view = await renderPlugin({
      plugin: announcementPlugin,
      route: announcementRoutes.routes.create,
      overrides: [session],
      apis: apis({ created }),
    });
    const title = await view.findByLabelText(/^Title/);
    typeInto({ element: title, value: "  Maintenance  " });
    typeInto({
      element: view.getByRole("textbox", { name: /^Message/ }),
      value: "Saturday 10:00 to 12:00.",
    });
    // The preview follows the draft.
    expect(view.getAllByText("Maintenance").length).toBeGreaterThan(0);
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Create announcement" }));
    });
    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]).toMatchObject({
      title: "Maintenance",
      message: "Saturday 10:00 to 12:00.",
      severity: "info",
      visibility: "all",
      displayMode: "both",
      active: true,
    });
    await waitFor(() =>
      expect(view.queryByRole("heading", { name: "New announcement", level: 1 })).toBeNull(),
    );
  });

  it("edits an existing announcement and sends the change", async () => {
    const updated: unknown[] = [];
    const view = await renderPlugin({
      plugin: announcementPlugin,
      route: announcementRoutes.routes.edit,
      routeParams: { announcementId: "a-1" },
      overrides: [session],
      apis: apis({ updated }),
    });
    const title = await view.findByLabelText(/^Title/);
    expect((title as HTMLInputElement).value).toBe("Planned upgrade");
    expect(view.getByRole("button", { name: "No changes" })).toBeTruthy();
    // Banner-only: no Home card in the preview.
    expect(view.queryByText("Card on Home")).toBeNull();
    typeInto({ element: title, value: "Planned upgrade (moved)" });
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    });
    await waitFor(() => expect(updated).toHaveLength(1));
    expect(updated[0]).toMatchObject({ id: "a-1", title: "Planned upgrade (moved)" });
  });

  it("shows not found for an unknown id instead of an empty form", async () => {
    const view = await renderPlugin({
      plugin: announcementPlugin,
      route: announcementRoutes.routes.edit,
      routeParams: { announcementId: "missing" },
      overrides: [session],
      apis: apis(),
    });
    expect(await view.findByText("Announcement not found")).toBeTruthy();
  });
});
