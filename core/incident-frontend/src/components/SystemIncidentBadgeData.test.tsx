import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
  teamPersona,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { IncidentApi } from "@checkstack/incident-common";
import {
  SystemIncidentBadgeDataProvider,
  useSystemIncidentBadgeDataOptional,
} from "./SystemIncidentBadgeData";

afterEach(() => cleanup());

const SYSTEM = "9645b47a-9dce-47d3-9313-4c36e7913509";

const Probe = () => {
  const data = useSystemIncidentBadgeDataOptional();
  const rows = data?.getIncidents(SYSTEM);
  return <span>rows:{rows === undefined ? "none" : rows.length}</span>;
};

const apis = [
  mockApi(IncidentApi, {
    getBulkIncidentsForSystems: async () => ({ incidents: { [SYSTEM]: [] } }),
  }),
];

const ui = (
  <SystemIncidentBadgeDataProvider systemIds={[SYSTEM]}>
    <Probe />
  </SystemIncidentBadgeDataProvider>
);

describe("SystemIncidentBadgeDataProvider", () => {
  it("bulk-reads a system a team member holds a grant on (no global rule)", async () => {
    const view = await renderPlugin({
      ui,
      as: teamPersona({ manageableTypes: ["catalog.system"], accessibleIds: { "catalog.system": [SYSTEM] } }),
      apis,
    });
    expect(await view.findByText("rows:0")).toBeTruthy();
  });

  it("fires no bulk read for a caller with neither a rule nor a grant", async () => {
    const view = await renderPlugin({ ui, as: userPersona({ rules: [] }), apis });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(view.getByText("rows:none")).toBeTruthy();
    const procedures = view.calls.map((call) => `${call.pluginId}.${call.procedure}`);
    expect(procedures).not.toContain("incident.getBulkIncidentsForSystems");
  });
});
