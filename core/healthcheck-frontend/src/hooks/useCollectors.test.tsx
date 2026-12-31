import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { createFrontendPlugin } from "@checkstack/frontend-api";
import { createRoutes, IaNodes, testPluginMetadata } from "@checkstack/common";
import {
  HealthCheckApi,
  healthCheckAccess,
  healthCheckResourceTypes,
  type CollectorDto,
  type HealthCheckStrategyDto,
  StrategyCategory,
} from "@checkstack/healthcheck-common";
import {
  cleanup,
  mockApi,
  renderPlugin,
  teamPersona,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { useCollectors } from "./useCollectors";
import { useStrategySchemas } from "@checkstack/healthcheck-common";

/**
 * Regression: the type-scoped editor reads (`getStrategies`, `getCollectors`)
 * also run on system pages (charts, the run detail panel) for status readers
 * who hold no health check grant. A plain `useQuery` fired a guaranteed 403
 * there and left the charts loading forever. They go through `useGatedQuery`.
 */

afterEach(() => cleanup());

const routes = createRoutes({
  plugin: { pluginId: "collectorprobe" },
  mount: "/collectorprobe",
  routes: { page: { path: "/", ia: { parent: IaNodes.settings, label: "Collector probe", icon: "Box" } } },
});

function Probe() {
  const { collectors, loading } = useCollectors("http");
  const schemas = useStrategySchemas("http");
  return (
    <p>
      {loading || schemas.loading
        ? "loading"
        : `collectors:${collectors.length} schemas:${schemas.schemas ? "yes" : "no"}`}
    </p>
  );
}

const probePlugin = createFrontendPlugin({
  metadata: testPluginMetadata({ pluginId: "collectorprobe" }),
  routes: [{ route: routes.routes.page, gate: { signedIn: true }, element: <Probe /> }],
});

const strategy: HealthCheckStrategyDto = {
  id: "http",
  displayName: "HTTP",
  category: StrategyCategory.NETWORKING,
  categoryLabel: "Networking",
  connectionIsTheCheck: false,
  example: "a web address",
  categoryOrder: 0,
  configSchema: {},
  resultSchema: {},
  aggregatedResultSchema: {},
};

const collector: CollectorDto = {
  id: "healthcheck-http.request",
  displayName: "Request",
  configSchema: {},
  resultSchema: {},
  aggregatedResultSchema: {},
  allowMultiple: false,
  result: { assertable: [], defaults: [] },
};

const healthCheckApi = mockApi(HealthCheckApi, {
  getStrategies: async () => [strategy],
  getCollectors: async () => [collector],
});

describe("type-scoped health check reads", () => {
  it("never fire for a caller without any health check grant, and do not hang loading", async () => {
    const view = await renderPlugin({
      plugin: probePlugin,
      route: routes.routes.page,
      as: userPersona(),
      apis: [healthCheckApi],
    });
    expect(await view.findByText("collectors:0 schemas:no")).toBeTruthy();
    const procedures = view.calls.map((call) => `${call.pluginId}.${call.procedure}`);
    expect(procedures).not.toContain("healthcheck.getStrategies");
    expect(procedures).not.toContain("healthcheck.getCollectors");
  });

  it("load for a team member with a health check grant (no global rule)", async () => {
    const view = await renderPlugin({
      plugin: probePlugin,
      route: routes.routes.page,
      as: teamPersona({ manageableTypes: [healthCheckResourceTypes.configuration] }),
      apis: [healthCheckApi],
    });
    expect(await view.findByText("collectors:1 schemas:yes")).toBeTruthy();
  });

  it("load for a caller with the global read rule", async () => {
    const view = await renderPlugin({
      plugin: probePlugin,
      route: routes.routes.page,
      as: userPersona({ rules: [healthCheckAccess.configuration.read.qualifiedId] }),
      apis: [healthCheckApi],
    });
    expect(await view.findByText("collectors:1 schemas:yes")).toBeTruthy();
  });
});
