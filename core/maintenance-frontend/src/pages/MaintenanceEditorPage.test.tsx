import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, fireEvent, waitFor } from "@testing-library/react";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import {
  maintenanceRoutes,
  type MaintenanceDetail,
  type MaintenanceWithSystems,
} from "@checkstack/maintenance-common";
import { MaintenanceApi } from "../api";
import maintenancePlugin from "../index";
import { maintenanceFieldAnchors } from "./maintenanceEditor.logic";

afterEach(() => cleanup());

/**
 * Type into a controlled input. Under Bun, react-dom is evaluated before the
 * test setup registers happy-dom, so React detects a value change on keyup:
 * focus first and finish with a keyup.
 */
function typeInto(el: HTMLElement, value: string): void {
  act(() => {
    el.focus();
    fireEvent.focusIn(el);
  });
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

const START = new Date(Date.now() + 2 * 60 * 60 * 1000);
const END = new Date(START.getTime() + 60 * 60 * 1000);

const existing: MaintenanceDetail = {
  id: "mt-1",
  title: "Database upgrade",
  description: "Upgrading Postgres",
  suppressNotifications: false,
  status: "scheduled",
  startAt: START,
  endAt: END,
  createdAt: START,
  updatedAt: START,
  systemIds: ["sys-1"],
  updates: [],
  links: [],
};

const created: MaintenanceWithSystems = {
  ...existing,
  id: "mt-new",
  title: "Cache flush",
};

const maintenanceApi = ({
  getFails = false,
}: { getFails?: boolean } = {}) =>
  mockApi(MaintenanceApi, {
    getMaintenance: async () => {
      if (getFails) throw new Error("backend down");
      return existing;
    },
    createMaintenance: async () => created,
    updateMaintenance: async () => existing,
  });

const callsTo = (
  calls: { procedure: string }[],
  procedure: string,
) => calls.filter((call) => call.procedure === procedure);

/** The save bar's primary button (the page title shares its label). */
const saveButton = (view: { getAllByRole: (role: string, options: { name: string }) => HTMLElement[] }, name: string) => {
  const buttons = view.getAllByRole("button", { name });
  return buttons[buttons.length - 1]!;
};

describe("Maintenance editor page: create", () => {
  it("renders the sections with the system from the link pre-selected", async () => {
    const view = await renderPlugin({
      plugin: maintenancePlugin,
      route: maintenanceRoutes.routes.create,
      search: "system=sys-1",
      apis: [maintenanceApi()],
    });
    expect(
      await view.findByRole("heading", { name: "Schedule maintenance", level: 1 }),
    ).toBeTruthy();
    for (const section of ["What", "When", "Affected systems", "Notifications", "Ownership"]) {
      expect(view.getByRole("heading", { name: section, level: 2 })).toBeTruthy();
    }
    expect(view.getByText("1 system", { exact: false })).toBeTruthy();
    expect(view.getByTestId("maintenance-window-preview").textContent).toContain(
      "(1 hour)",
    );
  });

  it("lists a blocker and jumps to it instead of saving", async () => {
    const view = await renderPlugin({
      plugin: maintenancePlugin,
      route: maintenanceRoutes.routes.create,
      search: "system=sys-1",
      apis: [maintenanceApi()],
    });
    await view.findByRole("heading", { name: "Schedule maintenance", level: 1 });
    fireEvent.click(saveButton(view, "Schedule maintenance"));
    // Inline and in the save bar's "Fix before saving".
    expect((await view.findAllByText(/^Enter a title\.?$/)).length).toBe(2);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(callsTo(view.calls, "createMaintenance")).toEqual([]);
  });

  it("marks every field a message leads to, and says that the description may stay empty", async () => {
    const view = await renderPlugin({
      plugin: maintenancePlugin,
      route: maintenanceRoutes.routes.create,
      apis: [maintenanceApi()],
    });
    await view.findByRole("heading", { name: "Schedule maintenance", level: 1 });
    fireEvent.click(saveButton(view, "Schedule maintenance"));
    await view.findAllByText(/^Enter a title\.?$/);
    for (const anchor of [maintenanceFieldAnchors.title, maintenanceFieldAnchors.systems]) {
      expect(document.getElementById(anchor)?.getAttribute("aria-invalid")).toBe("true");
    }
    const labelOf = (text: string) =>
      [...view.container.querySelectorAll("label")].find((label) => label.textContent?.startsWith(text))
        ?.textContent;
    expect(labelOf("Description")).toBe("DescriptionOptional");
  });

  it("schedules a valid window and leaves the editor", async () => {
    const view = await renderPlugin({
      plugin: maintenancePlugin,
      route: maintenanceRoutes.routes.create,
      search: "system=sys-1",
      apis: [maintenanceApi()],
    });
    const title = await view.findByLabelText("Title", { exact: false });
    typeInto(title, "Cache flush");
    fireEvent.click(saveButton(view, "Schedule maintenance"));
    await waitFor(() =>
      expect(callsTo(view.calls, "createMaintenance")).toHaveLength(1),
    );
    const [call] = callsTo(view.calls, "createMaintenance") as unknown as {
      input: { title: string; systemIds: string[] };
    }[];
    expect(call!.input.title).toBe("Cache flush");
    expect(call!.input.systemIds).toEqual(["sys-1"]);
    // Navigated to the new window's page (outside this route).
    await waitFor(() =>
      expect(
        view.queryByRole("heading", { name: "Schedule maintenance", level: 1 }),
      ).toBeNull(),
    );
  });

  it("is refused for a caller who may not schedule maintenance", async () => {
    const view = await renderPlugin({
      plugin: maintenancePlugin,
      route: maintenanceRoutes.routes.create,
      as: userPersona({ rules: [] }),
      apis: [maintenanceApi()],
    });
    expect(view.accessDenied).toBe(true);
  });
});

describe("Maintenance editor page: edit", () => {
  it("loads the window into the form without an ownership section", async () => {
    const view = await renderPlugin({
      plugin: maintenancePlugin,
      route: maintenanceRoutes.routes.edit,
      routeParams: { maintenanceId: "mt-1" },
      apis: [maintenanceApi()],
    });
    expect(
      await view.findByRole("heading", { name: "Database upgrade", level: 1 }),
    ).toBeTruthy();
    expect(
      (view.getByLabelText("Title", { exact: false }) as HTMLInputElement).value,
    ).toBe("Database upgrade");
    expect(view.queryByRole("heading", { name: "Ownership", level: 2 })).toBeNull();
    // Nothing changed yet.
    expect(view.getByRole("button", { name: "No changes" })).toBeTruthy();
  });

  it("saves a change and leaves the editor", async () => {
    const view = await renderPlugin({
      plugin: maintenancePlugin,
      route: maintenanceRoutes.routes.edit,
      routeParams: { maintenanceId: "mt-1" },
      apis: [maintenanceApi()],
    });
    const title = await view.findByLabelText("Title", { exact: false });
    typeInto(title, "Database upgrade v2");
    fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(callsTo(view.calls, "updateMaintenance")).toHaveLength(1),
    );
    const [call] = callsTo(view.calls, "updateMaintenance") as unknown as {
      input: { id: string; title: string };
    }[];
    expect(call!.input).toMatchObject({ id: "mt-1", title: "Database upgrade v2" });
    await waitFor(() =>
      expect(
        view.queryByRole("heading", { name: "Database upgrade", level: 1 }),
      ).toBeNull(),
    );
  });

  it("clears an emptied description", async () => {
    const view = await renderPlugin({
      plugin: maintenancePlugin,
      route: maintenanceRoutes.routes.edit,
      routeParams: { maintenanceId: "mt-1" },
      apis: [maintenanceApi()],
    });
    typeInto(await view.findByLabelText("Description", { exact: false }), "");
    fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(callsTo(view.calls, "updateMaintenance")).toHaveLength(1));
    expect(view.calls.find((call) => call.procedure === "updateMaintenance")?.input).toMatchObject({
      description: null,
    });
  });

  it("shows a failed load as an error, never as an empty form", async () => {
    const view = await renderPlugin({
      plugin: maintenancePlugin,
      route: maintenanceRoutes.routes.edit,
      routeParams: { maintenanceId: "mt-1" },
      apis: [maintenanceApi({ getFails: true })],
    });
    expect(await view.findByText("Could not load the maintenance.")).toBeTruthy();
    expect(view.queryByLabelText("Title", { exact: false })).toBeNull();
  });
});
