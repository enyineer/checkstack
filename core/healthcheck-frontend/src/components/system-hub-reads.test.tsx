import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { CatalogApi, type System } from "@checkstack/catalog-common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { MaintenanceApi } from "@checkstack/maintenance-common";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
  waitFor,
} from "@checkstack/test-utils-frontend";
import healthcheckPlugin from "../index";
import { SystemChecksOverviewCard } from "./SystemChecksOverviewCard";
import { HealthCheckSystemOverview } from "./HealthCheckSystemOverview";
import { CheckStatusPanel } from "./CheckStatusPanel";

/**
 * No false all-clear on the system hub: a FAILED health read shows an error,
 * never "no checks" / "No runs yet", and a caller who may not read health
 * status gets no section and no call.
 */

afterEach(() => cleanup());

const system: System = {
  id: "sys-1",
  name: "Checkout",
  description: null,
  metadata: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

const fail = async (): Promise<never> => {
  throw new Error("backend down");
};

const noop = () => {};

const cardUi = (
  <div data-testid="host">
    <SystemChecksOverviewCard
      system={system}
      environmentId={null}
      tabHref="/systems/sys-1/checks"
      onLoadingChange={noop}
    />
  </div>
);

const tabUi = (
  <div data-testid="host">
    <HealthCheckSystemOverview
      system={system}
      situation={undefined}
      environmentId={null}
      canManageSystem={false}
      subPath={null}
    />
  </div>
);

const otherApis = [
  mockApi(MaintenanceApi, {
    getMaintenanceWindowsForRange: async () => ({ maintenances: {} }),
  }),
  mockApi(CatalogApi, {
    listSystemEnvironments: async () => [],
    listEnvironments: async () => [],
  }),
];

/** Let the access verdict and any query settle before asserting absence. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe("system hub health reads", () => {
  it("the Overview card shows an error, not nothing, when the overview read fails", async () => {
    const view = await renderPlugin({
      plugin: healthcheckPlugin,
      ui: cardUi,
      apis: [
        mockApi(HealthCheckApi, {
          getSystemHealthOverview: fail,
          getSystemCheckHeartbeats: async () => ({ checks: {} }),
        }),
        ...otherApis,
      ],
    });
    await view.findByText("Could not load the health checks.");
  });

  it("the Overview card renders nothing and calls nothing for a caller without status read", async () => {
    const view = await renderPlugin({
      plugin: healthcheckPlugin,
      as: userPersona(),
      ui: cardUi,
      apis: [
        mockApi(HealthCheckApi, {
          getSystemHealthOverview: fail,
          getSystemCheckHeartbeats: fail,
        }),
        ...otherApis,
      ],
    });
    await waitFor(() => expect(view.getByTestId("host")).toBeTruthy());
    await settle();
    expect(view.getByTestId("host").textContent).toBe("");
    const procedures = view.calls.map((call) => call.procedure);
    expect(procedures).not.toContain("getSystemHealthOverview");
    expect(procedures).not.toContain("getSystemCheckHeartbeats");
  });

  it("the Checks tab shows an error, not an empty tab, when the overview read fails", async () => {
    const view = await renderPlugin({
      plugin: healthcheckPlugin,
      ui: tabUi,
      apis: [mockApi(HealthCheckApi, { getSystemHealthOverview: fail }), ...otherApis],
    });
    await view.findByText("Could not load the health checks.");
  });

  it("the Checks tab renders nothing and calls nothing for a caller without status read", async () => {
    const view = await renderPlugin({
      plugin: healthcheckPlugin,
      as: userPersona(),
      ui: tabUi,
      apis: [mockApi(HealthCheckApi, { getSystemHealthOverview: fail }), ...otherApis],
    });
    await waitFor(() => expect(view.getByTestId("host")).toBeTruthy());
    await settle();
    expect(view.getByTestId("host").textContent).toBe("");
    expect(view.calls.map((call) => call.procedure)).not.toContain(
      "getSystemHealthOverview",
    );
  });

  it("the check status panel shows an error, not 'No runs yet.', when the runs read fails", async () => {
    const view = await renderPlugin({
      plugin: healthcheckPlugin,
      ui: (
        <CheckStatusPanel
          configurationId="cfg-1"
          systems={[{ id: system.id, name: system.name }]}
          paused={false}
        />
      ),
      apis: [
        mockApi(HealthCheckApi, {
          getBulkSystemHealthMatrix: async () => ({ statuses: {} }),
          getDetailedHistory: fail,
        }),
        ...otherApis,
      ],
    });
    await view.findByText("Could not load the runs.");
    expect(view.queryByText("No runs yet.")).toBeNull();
  });

  it("the check status panel shows an error, not 'No runs yet', when the status read fails", async () => {
    const view = await renderPlugin({
      plugin: healthcheckPlugin,
      ui: (
        <CheckStatusPanel
          configurationId="cfg-1"
          systems={[{ id: system.id, name: system.name }]}
          paused={false}
        />
      ),
      apis: [
        mockApi(HealthCheckApi, {
          getBulkSystemHealthMatrix: fail,
          getDetailedHistory: async () => ({ runs: [], total: 0 }),
        }),
        ...otherApis,
      ],
    });
    // Once for the panel, once for the current status in it.
    expect(await view.findAllByText("Could not load the status.")).toHaveLength(2);
    expect(view.queryByText("No runs yet")).toBeNull();
  });
});
