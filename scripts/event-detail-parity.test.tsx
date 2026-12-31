import "../core/test-utils-frontend/src/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, mockApi, renderPlugin } from "../core/test-utils-frontend/src/index";
import { CatalogApi } from "../core/catalog-common/src/index";
import { IncidentApi, incidentRoutes } from "../core/incident-common/src/index";
import { MaintenanceApi, maintenanceRoutes } from "../core/maintenance-common/src/index";
import incidentPlugin from "../core/incident-frontend/src/index";
import maintenancePlugin from "../core/maintenance-frontend/src/index";

/**
 * An incident and a maintenance are the same kind of page: something happens to
 * systems for a while, and people read updates about it. Whoever learned one
 * must know the other, so both show the same sections in the same order.
 */

afterEach(() => cleanup());

const at = new Date("2026-06-01T04:38:00Z");
const shared = {
  title: "Database upgrade",
  description: "Upgrading Postgres",
  suppressNotifications: false,
  createdAt: at,
  updatedAt: at,
  systemIds: ["sys-1"],
  updates: [],
  links: [],
};

const catalog = mockApi(CatalogApi, { listSystems: async () => ({ systems: [] }) });

const pages = {
  incident: ({ fails = false }: { fails?: boolean } = {}) =>
    renderPlugin({
      plugin: incidentPlugin,
      route: incidentRoutes.routes.detail,
      routeParams: { incidentId: "inc-1" },
      apis: [
        catalog,
        mockApi(IncidentApi, {
          getIncident: async () => {
            if (fails) throw new Error("backend down");
            return {
              ...shared,
              id: "inc-1",
              number: 7,
              reference: "INC-7",
              status: "investigating",
              severity: "major",
              healthOverride: null,
            };
          },
        }),
      ],
    }),
  maintenance: ({ fails = false }: { fails?: boolean } = {}) =>
    renderPlugin({
      plugin: maintenancePlugin,
      route: maintenanceRoutes.routes.detail,
      routeParams: { maintenanceId: "mt-1" },
      apis: [
        catalog,
        mockApi(MaintenanceApi, {
          getMaintenance: async () => {
            if (fails) throw new Error("backend down");
            return { ...shared, id: "mt-1", status: "in_progress", startAt: at, endAt: new Date("2099-01-01T00:00:00Z") };
          },
        }),
      ],
    }),
};

/** The one section only an incident has: the problems it was opened for. */
const INCIDENT_ONLY = "Linked problems";

async function sectionsOf(kind: keyof typeof pages): Promise<string[]> {
  const view = await pages[kind]();
  await view.findByRole("heading", { name: shared.title, level: 1 });
  await view.findByRole("heading", { name: "Summary" });
  const names = view
    .getAllByRole("heading", { level: 2 })
    .map((heading) => heading.textContent ?? "")
    .filter((name) => name !== INCIDENT_ONLY);
  cleanup();
  return names;
}

describe("the incident page and the maintenance page", () => {
  it("show the same sections in the same order", async () => {
    const incident = await sectionsOf("incident");
    expect(incident.slice(0, 4)).toEqual(["Summary", "Status updates", "Links", "Affected system"]);
    expect(await sectionsOf("maintenance")).toEqual(incident);
  });

  for (const kind of ["incident", "maintenance"] as const) {
    it(`${kind}: the name stands once, and the header has no way back of its own`, async () => {
      const view = await pages[kind]();
      await view.findByRole("heading", { name: "Summary" });
      expect(view.getAllByRole("heading", { name: shared.title })).toHaveLength(1);
      expect(view.queryByText(/Back to/)).toBeNull();
    });

    it(`${kind}: a failed load is an error to try again, not a page that is gone`, async () => {
      const view = await pages[kind]({ fails: true });
      expect((await view.findAllByText(/Could not load/)).length).toBeGreaterThan(0);
      expect(view.queryByText(/not found|deleted/i)).toBeNull();
    });
  }

  it("their lists show a description without its Markdown signs", async () => {
    for (const file of [
      "core/incident-frontend/src/pages/IncidentsPage.tsx",
      "core/incident-frontend/src/components/SystemIncidentsTab.tsx",
      "core/maintenance-frontend/src/pages/MaintenancesPage.tsx",
      "core/maintenance-frontend/src/components/SystemMaintenanceSection.tsx",
    ]) {
      const source = await Bun.file(file).text();
      expect(source, file).toMatch(/stripMarkdown\((incident|maintenance)\.description\)/);
      expect(source, file).not.toMatch(/ description: \(\w+\) => \w+\.description,/);
    }
  });
});
