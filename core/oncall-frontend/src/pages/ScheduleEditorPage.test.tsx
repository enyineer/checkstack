import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, fireEvent, waitFor } from "@testing-library/react";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { CatalogApi } from "@checkstack/catalog-common";
import { AuthApi } from "@checkstack/auth-common";
import { oncallRoutes, type ScheduleDetail } from "@checkstack/oncall-common";
import { OncallApi } from "../api";
import oncallPlugin from "../index";

afterEach(() => cleanup());

/** Type into a controlled input (focus first, finish with a keyup; see the maintenance editor test). */
function typeInto(el: HTMLElement, value: string): void {
  act(() => {
    el.focus();
    fireEvent.focusIn(el);
  });
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

const now = new Date();

const existing: ScheduleDetail = {
  id: "sched-1",
  name: "Platform rotation",
  description: null,
  timeZone: "UTC",
  providerId: "oncall.native",
  providerConfigRef: null,
  externalScheduleId: null,
  createdAt: now,
  updatedAt: now,
  overrides: [],
  people: [
    { userId: "u1", name: "Alice" },
    { userId: "u2", name: "Bob" },
  ],
  layers: [
    {
      id: "layer-1",
      scheduleId: "sched-1",
      position: 0,
      name: "Primary",
      startDate: "2026-01-05",
      handoffTime: "09:00",
      rotationLength: 1,
      rotationUnit: "weeks",
      simultaneous: false,
      participants: ["u1", "u2"],
      restrictions: [],
    },
  ],
};

const api = ({ getFails = false }: { getFails?: boolean } = {}) =>
  mockApi(OncallApi, {
    getSchedule: async () => {
      if (getFails) throw new Error("backend down");
      return existing;
    },
    createSchedule: async () => ({ id: "sched-new" }),
    updateSchedule: async () => ({ id: "sched-1" }),
    previewScheduleWarnings: async ({ userIds }: { userIds: string[] }) =>
      userIds.includes("u2")
        ? [
            {
              kind: "no-alert-channel" as const,
              userId: "u2",
              name: "Bob",
              message: "Bob has no working notification channel",
            },
          ]
        : [],
    whoIsOnCallForSchedules: async () => ({
      schedules: {
        "sched-1": { current: [{ userId: "u1", name: "Alice" }], unknownReason: null },
      },
    }),
    listAttachmentsForSchedule: async () => [],
    listPolicies: async () => [],
  });
const enrichment = [
  mockApi(CatalogApi, {
    listSystems: async () => ({ systems: [] }),
    listGroups: async () => [],
  }),
  mockApi(AuthApi, { getTeams: async () => [] }),
];

/** The schedule name field (its label is a substring of "Layer name"). */
function nameInput(view: { container: HTMLElement }): HTMLInputElement {
  return view.container.querySelector("#oc-name") as HTMLInputElement;
}

const callsTo = (calls: { procedure: string }[], procedure: string) =>
  calls.filter((call) => call.procedure === procedure);

describe("schedule editor: create", () => {
  it("renders the sections and a default Primary layer", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.scheduleCreate,
      apis: [api(), ...enrichment],
    });
    expect(
      await view.findByRole("heading", {
        name: "New on-call schedule",
        level: 1,
      }),
    ).toBeTruthy();
    for (const section of ["Basics", "Layers", "Next 14 days"]) {
      expect(
        view.getByRole("heading", { name: section, level: 2 }),
      ).toBeTruthy();
    }
    // Overrides and attachments need a saved schedule.
    expect(
      view.queryByRole("heading", { name: "Overrides", level: 2 }),
    ).toBeNull();
    expect(
      (view.getByLabelText("Layer name", { exact: false }) as HTMLInputElement)
        .value,
    ).toBe("Primary");
  });

  it("lists the blockers and saves nothing while the name and the people are missing", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.scheduleCreate,
      apis: [api(), ...enrichment],
    });
    await view.findByRole("heading", {
      name: "New on-call schedule",
      level: 1,
    });
    const buttons = view.getAllByRole("button", { name: "Create on-call schedule" });
    fireEvent.click(buttons[buttons.length - 1]!);
    expect(
      (await view.findAllByText("Enter a name.")).length,
    ).toBeGreaterThan(0);
    expect(view.container.textContent).toContain(
      "Primary needs at least one person.",
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(callsTo(view.calls, "createSchedule")).toEqual([]);
  });

  it("is refused for a caller who may not create schedules", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.scheduleCreate,
      as: userPersona({ rules: [] }),
      apis: [api(), ...enrichment],
    });
    expect(view.accessDenied).toBe(true);
  });
});

describe("schedule editor: edit", () => {
  it("loads the schedule, shows one timeline row per layer plus the result, and the edit-only sections", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.scheduleEdit,
      routeParams: { scheduleId: "sched-1" },
      apis: [api(), ...enrichment],
    });
    expect(
      await view.findByRole("heading", { name: "On-call schedule", level: 1 }),
    ).toBeTruthy();
    expect(nameInput(view).value).toBe("Platform rotation");
    const timeline = view.getByTestId("schedule-timeline");
    expect(timeline.textContent).toContain("Primary");
    expect(timeline.textContent).toContain("On call");
    // The rotation produces shifts for Alice and Bob in the next 14 days.
    expect(timeline.textContent).toMatch(/Alice|Bob/);
    // Who is on call now stands under the title, before any scrolling (GH-64).
    await waitFor(() =>
      expect(view.container.textContent).toContain("On call now: Alice"),
    );
    for (const section of ["Overrides", "Attached to"]) {
      expect(
        view.getByRole("heading", { name: section, level: 2 }),
      ).toBeTruthy();
    }
    expect(view.getByRole("button", { name: "No changes" })).toBeTruthy();
  });

  it("saves a change with the layers as they are", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.scheduleEdit,
      routeParams: { scheduleId: "sched-1" },
      apis: [api(), ...enrichment],
    });
    await view.findByRole("heading", { name: "On-call schedule", level: 1 });
    typeInto(nameInput(view), "Platform on-call");
    fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(callsTo(view.calls, "updateSchedule")).toHaveLength(1),
    );
    const [call] = callsTo(view.calls, "updateSchedule") as unknown as {
      input: {
        id: string;
        name: string;
        layers: Array<{ participants: string[] }>;
      };
    }[];
    expect(call!.input).toMatchObject({
      id: "sched-1",
      name: "Platform on-call",
    });
    expect(call!.input.layers[0]!.participants).toEqual(["u1", "u2"]);
  });

  it("treats what was saved as the stored schedule from then on", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.scheduleEdit,
      routeParams: { scheduleId: "sched-1" },
      apis: [api(), ...enrichment],
    });
    await view.findByRole("heading", { name: "On-call schedule", level: 1 });
    typeInto(nameInput(view), "Platform on-call");
    fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    // Saved: nothing is left to save or to lose.
    expect(await view.findByRole("button", { name: "No changes" })).toBeTruthy();
    // The name from before the save is a change now, and can be saved.
    typeInto(nameInput(view), "Platform rotation");
    fireEvent.click(await view.findByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(callsTo(view.calls, "updateSchedule")).toHaveLength(2),
    );
    expect(await view.findByRole("button", { name: "No changes" })).toBeTruthy();
    // Discard returns to what is stored.
    typeInto(nameInput(view), "Something else");
    fireEvent.click(await view.findByRole("button", { name: /^(Discard|Undo|Reset)/ }));
    await waitFor(() => expect(nameInput(view).value).toBe("Platform rotation"));
  });

  it("keeps the form and its preview when the time zone is cleared", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.scheduleEdit,
      routeParams: { scheduleId: "sched-1" },
      apis: [api(), ...enrichment],
    });
    await view.findByRole("heading", { name: "On-call schedule", level: 1 });
    fireEvent.click(await view.findByRole("button", { name: /^Remove .*UTC/ }));
    fireEvent.click(await view.findByRole("button", { name: "Save changes" }));
    expect(nameInput(view).value).toBe("Platform rotation");
    expect(view.getByTestId("schedule-timeline").textContent).toMatch(/Alice|Bob/);
    expect(callsTo(view.calls, "updateSchedule")).toEqual([]);
  });

  it("shows a failed load as an error, never as an empty form", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.scheduleEdit,
      routeParams: { scheduleId: "sched-1" },
      apis: [api({ getFails: true }), ...enrichment],
    });
    expect(await view.findByText("Could not load the schedule.")).toBeTruthy();
    expect(nameInput(view)).toBeNull();
  });
});

describe("schedule editor: people no channel reaches", () => {
  it("names them next to the layers", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.scheduleEdit,
      routeParams: { scheduleId: "sched-1" },
      apis: [api(), ...enrichment],
    });
    expect(
      await view.findByText("1 person can only be reached in the app"),
    ).toBeTruthy();
  });
});
