import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
  type Persona,
} from "@checkstack/test-utils-frontend";
import { filterReadableExtensions } from "@checkstack/frontend-api";
import {
  CatalogApi,
  catalogAccess,
  type System,
} from "@checkstack/catalog-common";
import { incidentAccess } from "@checkstack/incident-common";
import { IncidentApi } from "./api";
import incidentPlugin from "./index";
import { SystemIncidentsTab } from "./components/SystemIncidentsTab";
import { SystemOpenIncidentsCard } from "./components/SystemOpenIncidentsCard";
import { IncidentsPage } from "./pages/IncidentsPage";

afterEach(() => cleanup());

const system: System = {
  id: "sys-1",
  name: "Checkout",
  description: null,
  metadata: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

const tabContext = {
  system,
  situation: undefined,
  environmentId: null,
  canManageSystem: false,
  subPath: null,
};

// System-hub reads are delegated to the system (`instanceAccess: parent`):
// the backend also needs read on the system, so the reader holds both.
const SYSTEM_READ = catalogAccess.system.read.qualifiedId;
const reader = () =>
  userPersona({ rules: [incidentAccess.incident.read.qualifiedId, SYSTEM_READ] });
const nobody = () => userPersona({ rules: [] });

const failing = () =>
  mockApi(IncidentApi, {
    listIncidents: async () => {
      throw new Error("backend down");
    },
    getIncidentsForSystem: async () => {
      throw new Error("backend down");
    },
  });

const empty = () =>
  mockApi(IncidentApi, {
    listIncidents: async () => ({ items: [], total: 0, limit: 100, offset: 0 }),
    getIncidentsForSystem: async () => [],
  });

const catalog = () =>
  mockApi(CatalogApi, { listSystems: async () => ({ systems: [system] }) });

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const incidentCalls = (calls: { pluginId: string }[]) =>
  calls.filter((call) => call.pluginId === IncidentApi.pluginId).length;

describe("Incidents list page", () => {
  it("shows a failed read as an error, never as 'No open incidents'", async () => {
    const view = await renderPlugin({
      ui: <IncidentsPage />,
      as: reader(),
      apis: [failing(), catalog()],
    });
    expect(await view.findByText("Could not load the incidents.")).toBeTruthy();
    expect(view.queryByText(/No open incidents/)).toBeNull();
  });

  it("shows the empty state for a ready empty list", async () => {
    const view = await renderPlugin({
      ui: <IncidentsPage />,
      as: reader(),
      apis: [empty(), catalog()],
    });
    expect(await view.findByText("No open incidents")).toBeTruthy();
  });

  it("never calls the list or claims an all-clear for a caller who may not read", async () => {
    const view = await renderPlugin({
      ui: <IncidentsPage />,
      as: nobody(),
      apis: [empty(), catalog()],
    });
    await settle();
    expect(view.queryByText(/No open incidents/)).toBeNull();
    expect(incidentCalls(view.calls)).toBe(0);
  });
});

describe("System hub incidents tab", () => {
  it("shows a failed read as an error, never as a clean record", async () => {
    const view = await renderPlugin({
      ui: <SystemIncidentsTab {...tabContext} />,
      as: reader(),
      apis: [failing()],
    });
    expect(await view.findByText("Could not load the incidents.")).toBeTruthy();
    expect(view.queryByText("Clean record")).toBeNull();
  });

  it("renders nothing and calls nothing for a caller who may not read", async () => {
    const view = await renderPlugin({
      ui: <SystemIncidentsTab {...tabContext} />,
      as: nobody(),
      apis: [empty()],
    });
    await settle();
    expect(view.queryByText("Clean record")).toBeNull();
    expect(incidentCalls(view.calls)).toBe(0);
  });
});

describe("System hub open incidents card", () => {
  const renderCard = ({ as, apis }: { as: Persona; apis: ReturnType<typeof empty>[] }) =>
    renderPlugin({
      ui: (
        <SystemOpenIncidentsCard
          system={system}
          environmentId={null}
          tabHref="/systems/sys-1/incidents"
          onLoadingChange={() => {}}
        />
      ),
      as,
      apis,
    });

  it("shows a failed read as an error, not as an absent card", async () => {
    const view = await renderCard({ as: reader(), apis: [failing()] });
    expect(await view.findByText("Could not load the incidents.")).toBeTruthy();
  });

  it("renders nothing and calls nothing for a caller who may not read", async () => {
    const view = await renderCard({ as: nobody(), apis: [empty()] });
    await settle();
    expect(view.queryByTestId("system-open-incidents-card")).toBeNull();
    expect(incidentCalls(view.calls)).toBe(0);
  });

  it("is not mounted by the hub for a caller who may not read incidents", () => {
    const extensions = (incidentPlugin.extensions ?? []).filter((extension) =>
      [
        "incident.system-overview.open-incidents",
        "incident.system-tab.incidents",
      ].includes(extension.id),
    );
    expect(extensions).toHaveLength(2);
    const visible = (persona: Persona) =>
      filterReadableExtensions({ extensions, principal: persona.principal }).length;
    expect(visible(nobody())).toBe(0);
    expect(visible(reader())).toBe(2);
  });
});
