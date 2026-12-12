import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
  teamPersona,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { IncidentApi } from "@checkstack/incident-common";
import { MaintenanceApi } from "@checkstack/maintenance-common";
import { SystemBadgeDataProvider, useSystemBadgeData } from "./SystemBadgeDataProvider";

afterEach(() => cleanup());

const SYSTEM = "9645b47a-9dce-47d3-9313-4c36e7913509";

const HealthProbe = () => {
  const { getSystemBadgeData } = useSystemBadgeData();
  return <span>health:{getSystemBadgeData(SYSTEM)?.health?.status ?? "none"}</span>;
};

const apis = [
  mockApi(HealthCheckApi, {
    getBulkSystemHealthStatus: async () => ({
      statuses: {
        [SYSTEM]: { status: "unhealthy", evaluatedAt: new Date(), checkStatuses: [] },
      },
    }),
  }),
  mockApi(IncidentApi, { getBulkIncidentsForSystems: async () => ({ incidents: {} }) }),
  mockApi(MaintenanceApi, { getBulkMaintenancesForSystems: async () => ({ maintenances: {} }) }),
];

const ui = (
  <SystemBadgeDataProvider systemIds={[SYSTEM]} environmentId={null}>
    <HealthProbe />
  </SystemBadgeDataProvider>
);

describe("SystemBadgeDataProvider", () => {
  it("reads the health of a system a team member holds a grant on (no global rule)", async () => {
    const view = await renderPlugin({
      ui,
      as: teamPersona({ manageableTypes: ["catalog.system"], accessibleIds: { "catalog.system": [SYSTEM] } }),
      apis,
    });
    expect(await view.findByText("health:unhealthy")).toBeTruthy();
  });

  it("fires no bulk read for a caller with neither a rule nor a grant", async () => {
    const view = await renderPlugin({ ui, as: userPersona({ rules: [] }), apis });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(view.getByText("health:none")).toBeTruthy();
    const procedures = view.calls.map((call) => `${call.pluginId}.${call.procedure}`);
    expect(procedures).not.toContain("healthcheck.getBulkSystemHealthStatus");
  });
});
