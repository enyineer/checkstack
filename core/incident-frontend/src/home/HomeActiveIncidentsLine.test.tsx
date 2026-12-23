import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import {
  filterReadableExtensions,
  useHomeAttention,
} from "@checkstack/frontend-api";
import { IncidentApi, incidentAccess } from "@checkstack/incident-common";
import incidentPlugin from "../index";
import { HomeActiveIncidentsLine } from "./HomeActiveIncidentsLine";

afterEach(() => cleanup());

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

const incident = (over: Record<string, unknown> = {}) => ({
  id: "i1",
  number: 208,
  reference: "INC-208",
  title: "Checkout errors",
  status: "investigating" as const,
  severity: "major" as const,
  suppressNotifications: false,
  healthOverride: null,
  createdAt: minutesAgo(90),
  updatedAt: minutesAgo(90),
  systemIds: [],
  ...over,
});

const update = (createdAt: Date) => ({
  id: "u1",
  incidentId: "i1",
  message: "Looking",
  visibility: "public" as const,
  createdAt,
});

const reader = () => userPersona({ rules: [incidentAccess.incident.read.qualifiedId] });

/** What the shell reads: Home's attention state. */
function Attention() {
  const { red, loaded } = useHomeAttention();
  return <output data-testid="attention">{`${loaded}:${red}`}</output>;
}

const mountLine = () => (
  <>
    <Attention />
    <HomeActiveIncidentsLine />
  </>
);

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe("Home active incidents line", () => {
  it("shows reference, impact, age and a highlighted overdue update, linking to the incident", async () => {
    const view = await renderPlugin({
      ui: mountLine(),
      as: reader(),
      apis: [
        mockApi(IncidentApi, {
          listIncidents: async () => ({ items: [incident()], total: 1, limit: 20, offset: 0 }),
          getBulkIncidentUpdates: async () => ({ updates: { i1: [update(minutesAgo(61))] } }),
        }),
      ],
    });
    await view.findByText("INC-208");
    expect(view.getByText("Checkout errors").closest("a")?.getAttribute("href")).toContain("i1");
    expect(view.getByText("Major")).toBeTruthy();
    const stale = await view.findByText(/^no update for 1 h/);
    expect(stale.getAttribute("data-stale")).toBe("true");
  });

  it("reports Home red while an incident is active", async () => {
    const view = await renderPlugin({
      ui: mountLine(),
      as: reader(),
      apis: [
        mockApi(IncidentApi, {
          listIncidents: async () => ({ items: [incident()], total: 1, limit: 20, offset: 0 }),
          getBulkIncidentUpdates: async () => ({ updates: {} }),
        }),
      ],
    });
    await view.findByText("INC-208");
    expect(view.getByTestId("attention").textContent).toBe("true:true");
  });

  it("shows three lines and an 'N more' link to the list", async () => {
    const items = ["a", "b", "c", "d", "e"].map((id, index) =>
      incident({ id, reference: `INC-${index + 1}`, title: `Incident ${id}`, createdAt: minutesAgo(10 + index) }),
    );
    const view = await renderPlugin({
      ui: mountLine(),
      as: reader(),
      apis: [
        mockApi(IncidentApi, {
          listIncidents: async () => ({ items, total: 5, limit: 20, offset: 0 }),
          getBulkIncidentUpdates: async () => ({ updates: {} }),
        }),
      ],
    });
    await view.findByText("Incident a");
    expect(view.container.querySelectorAll("li")).toHaveLength(3);
    expect(view.getByText("2 more").closest("a")?.getAttribute("href")).toBe("/incidents");
  });

  it("renders nothing, never '0 incidents', and stays calm when none is active", async () => {
    const view = await renderPlugin({
      ui: <div data-testid="host">{mountLine()}</div>,
      as: reader(),
      apis: [
        mockApi(IncidentApi, {
          listIncidents: async () => ({ items: [], total: 0, limit: 20, offset: 0 }),
          getBulkIncidentUpdates: async () => ({ updates: {} }),
        }),
      ],
    });
    await settle();
    expect(view.getByTestId("host").textContent).toBe("true:false");
  });

  it("says it could not load, with Retry, when the read fails", async () => {
    const view = await renderPlugin({
      ui: mountLine(),
      as: reader(),
      apis: [
        mockApi(IncidentApi, {
          listIncidents: async () => {
            throw new Error("backend down");
          },
          getBulkIncidentUpdates: async () => ({ updates: {} }),
        }),
      ],
    });
    await view.findByText("Could not load the incidents.");
    expect(view.getByText("Retry")).toBeTruthy();
    // An unknown is not "all clear" and not "red": it reports nothing.
    expect(view.getByTestId("attention").textContent).toBe("false:false");
  });

  it("makes no read for a guest who may not read incidents", async () => {
    const view = await renderPlugin({
      ui: <div data-testid="host">{mountLine()}</div>,
      as: userPersona({ rules: [] }),
      apis: [
        mockApi(IncidentApi, {
          listIncidents: async () => ({ items: [incident()], total: 1, limit: 20, offset: 0 }),
        }),
      ],
    });
    await settle();
    expect(view.getByTestId("attention").textContent).toBe("false:false");
    expect(view.container.querySelectorAll("li")).toHaveLength(0);
    expect(view.calls.filter((call) => call.pluginId === IncidentApi.pluginId)).toHaveLength(0);
  });

  it("is dropped by the shell for a caller who may not read incidents", () => {
    const extension = (incidentPlugin.extensions ?? []).find((e) => e.id.endsWith("home-active-incidents"));
    expect(extension).toBeDefined();
    const run = (persona: ReturnType<typeof userPersona>) =>
      filterReadableExtensions({
        extensions: extension ? [extension] : [],
        principal: persona.principal,
      }).length;
    expect(run(userPersona({ rules: [] }))).toBe(0);
    expect(run(reader())).toBe(1);
  });
});
