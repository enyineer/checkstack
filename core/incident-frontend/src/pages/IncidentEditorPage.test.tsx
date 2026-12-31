import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { mockApi, renderPlugin } from "@checkstack/test-utils-frontend";
import {
  incidentRoutes,
  type IncidentDetail,
  type IncidentWithSystems,
} from "@checkstack/incident-common";
import { IncidentApi } from "../api";
import incidentPlugin from "../index";
import { INCIDENT_EDITOR_ANCHORS } from "./incidentEditor.logic";

afterEach(() => cleanup());

const incident: IncidentDetail = {
  id: "inc-1",
  number: 7,
  reference: "INC-7",
  title: "Checkout API degraded",
  description: "Slow responses",
  status: "investigating",
  severity: "major",
  suppressNotifications: false,
  healthOverride: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  systemIds: ["sys-1"],
  updates: [],
  links: [],
};

interface Recorded {
  created: unknown[];
  updated: unknown[];
}

const incidentApi = ({
  recorded,
  getIncident = async () => incident,
}: {
  recorded: Recorded;
  getIncident?: () => Promise<IncidentDetail | null>;
}) =>
  mockApi(IncidentApi, {
    getIncident,
    createIncident: async (input) => {
      recorded.created.push(input);
      const created: IncidentWithSystems = {
        ...incident,
        id: "inc-new",
        title: input.title,
        systemIds: input.systemIds,
      };
      return created;
    },
    updateIncident: async (input) => {
      recorded.updated.push(input);
      return { ...incident, title: input.title ?? incident.title };
    },
  });

/** Type into a field the way the test DOM needs (the change lands on keyup). */
function typeInto(el: HTMLElement, value: string) {
  fireEvent.focusIn(el);
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

const fresh = (): Recorded => ({ created: [], updated: [] });

describe("IncidentEditorPage (create)", () => {
  it("renders the sections and keeps the URL prefill", async () => {
    const recorded = fresh();
    const view = await renderPlugin({
      plugin: incidentPlugin,
      route: incidentRoutes.routes.create,
      search: "system=sys-1&title=Payments%20degraded&severity=critical&problem=prob-1",
      apis: [incidentApi({ recorded })],
    });
    expect(await view.findByRole("heading", { name: "Report incident", level: 1 })).toBeTruthy();
    for (const section of ["What happened", "Affected systems", "Notifications", "Ownership"]) {
      expect(view.getByRole("heading", { name: section })).toBeTruthy();
    }
    expect((view.getByLabelText(/^Title/) as HTMLInputElement).value).toBe("Payments degraded");
    expect(view.getByRole("radio", { name: "Critical" }).getAttribute("aria-checked")).toBe("true");
    expect(view.getByText("Opened from a problem")).toBeTruthy();
  });

  it("does not save with a blocker: it names the issue instead", async () => {
    const recorded = fresh();
    const view = await renderPlugin({
      plugin: incidentPlugin,
      route: incidentRoutes.routes.create,
      apis: [incidentApi({ recorded })],
    });
    fireEvent.click(await view.findByRole("button", { name: "Report incident" }));
    await waitFor(() => expect(view.getAllByText("Enter a title.").length).toBeGreaterThan(0));
    expect(view.getAllByText("Choose at least one system.").length).toBeGreaterThan(0);
    // Every field a message leads to says so itself.
    for (const anchor of Object.values(INCIDENT_EDITOR_ANCHORS)) {
      expect(document.getElementById(anchor)?.getAttribute("aria-invalid")).toBe("true");
    }
    expect(recorded.created).toEqual([]);
  });

  it("reports a valid incident and leaves the editor for the new incident", async () => {
    const recorded = fresh();
    const view = await renderPlugin({
      plugin: incidentPlugin,
      route: incidentRoutes.routes.create,
      search: "system=sys-1&problem=prob-1",
      apis: [incidentApi({ recorded })],
    });
    typeInto(await view.findByLabelText(/^Title/), "Checkout down");
    fireEvent.click(view.getByRole("radio", { name: "Down" }));
    fireEvent.click(view.getByRole("button", { name: "Report incident" }));
    await waitFor(() => expect(recorded.created.length).toBe(1));
    expect(recorded.created[0]).toMatchObject({
      title: "Checkout down",
      severity: "major",
      healthOverride: "unhealthy",
      systemIds: ["sys-1"],
      fromProblemIds: ["prob-1"],
    });
    // Navigated away to the incident (outside the mounted route).
    await waitFor(() =>
      expect(view.queryByRole("heading", { name: "Report incident", level: 1 })).toBeNull(),
    );
  });
});

describe("IncidentEditorPage (edit)", () => {
  it("seeds the saved incident and saves the change", async () => {
    const recorded = fresh();
    const view = await renderPlugin({
      plugin: incidentPlugin,
      route: incidentRoutes.routes.edit,
      routeParams: { incidentId: "inc-1" },
      apis: [incidentApi({ recorded })],
    });
    const title = (await view.findByLabelText(/^Title/)) as HTMLInputElement;
    expect(title.value).toBe("Checkout API degraded");
    expect(view.queryByRole("heading", { name: "Ownership" })).toBeNull();
    typeInto(title, "Checkout API down");
    fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(recorded.updated.length).toBe(1));
    expect(recorded.updated[0]).toMatchObject({
      id: "inc-1",
      title: "Checkout API down",
      systemIds: ["sys-1"],
      healthOverride: null,
    });
    await waitFor(() =>
      expect(view.queryByRole("heading", { name: "Edit incident", level: 1 })).toBeNull(),
    );
  });

  it("clears an emptied description and keeps what is typed when a refresh fails", async () => {
    const recorded = fresh();
    let backendDown = false;
    const view = await renderPlugin({
      plugin: incidentPlugin,
      route: incidentRoutes.routes.edit,
      routeParams: { incidentId: "inc-1" },
      apis: [
        incidentApi({
          recorded,
          getIncident: async () => {
            if (backendDown) throw new Error("backend down");
            return incident;
          },
        }),
      ],
    });
    typeInto(await view.findByLabelText(/^Title/), "Typed for a long time");
    typeInto(view.getByLabelText(/^Description/), "");

    backendDown = true;
    await act(async () => {
      await view.refetchAll();
      // The page hears of the failure a moment later.
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect((view.getByLabelText(/^Title/) as HTMLInputElement).value).toBe("Typed for a long time");

    fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(recorded.updated.length).toBe(1));
    expect(recorded.updated[0]).toMatchObject({ title: "Typed for a long time", description: null });
  });

  it("shows a failed load as an error, never as an empty form", async () => {
    const view = await renderPlugin({
      plugin: incidentPlugin,
      route: incidentRoutes.routes.edit,
      routeParams: { incidentId: "inc-1" },
      apis: [
        incidentApi({
          recorded: fresh(),
          getIncident: async () => {
            throw new Error("backend down");
          },
        }),
      ],
    });
    expect(await view.findByText("Could not load the incident.")).toBeTruthy();
    expect(view.queryByLabelText(/^Title/)).toBeNull();
  });

  it("answers a refused record like a missing one, so it does not say that it exists", async () => {
    const view = await renderPlugin({
      plugin: incidentPlugin,
      route: incidentRoutes.routes.edit,
      routeParams: { incidentId: "inc-1" },
      apis: [
        incidentApi({
          recorded: fresh(),
          getIncident: async () => {
            throw Object.assign(new Error("Forbidden"), { code: "FORBIDDEN", status: 403 });
          },
        }),
      ],
    });
    expect(await view.findByText("Incident not found")).toBeTruthy();
    expect(view.getByRole("link", { name: /back/i })).toBeTruthy();
    expect(view.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(view.container.textContent).not.toMatch(/Forbidden|Access denied|Could not load/);
  });

  it("says when the incident does not exist", async () => {
    const view = await renderPlugin({
      plugin: incidentPlugin,
      route: incidentRoutes.routes.edit,
      routeParams: { incidentId: "missing" },
      apis: [incidentApi({ recorded: fresh(), getIncident: async () => null })],
    });
    expect(await view.findByText("Incident not found")).toBeTruthy();
  });
});

describe("the incident page", () => {
  it("keeps a half-written update when a refresh of the incident fails", async () => {
    let backendDown = false;
    const view = await renderPlugin({
      plugin: incidentPlugin,
      route: incidentRoutes.routes.detail,
      routeParams: { incidentId: "inc-1" },
      apis: [
        incidentApi({
          recorded: fresh(),
          getIncident: async () => {
            if (backendDown) throw new Error("backend down");
            return incident;
          },
        }),
      ],
    });
    fireEvent.click(await view.findByRole("button", { name: "Add update" }));
    expect(view.getByRole("button", { name: "Post update" })).toBeTruthy();

    backendDown = true;
    await act(async () => {
      await view.refetchAll();
      // The page hears of the failure a moment later.
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(view.getByRole("button", { name: "Post update" })).toBeTruthy();
    expect(view.queryByText("Could not load the incident.")).toBeNull();
  });
});
