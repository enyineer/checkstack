import "@checkstack/test-utils-frontend/setup";
import { cleanup, mockApi, renderPlugin } from "@checkstack/test-utils-frontend";
import { afterEach, expect, it } from "bun:test";
import { CatalogApi, catalogRoutes } from "@checkstack/catalog-common";
import { catalogPlugin } from "../../index";

afterEach(cleanup);

it("says that health checks could not be read, and claims nothing about use", async () => {
  const at = new Date("2026-01-01T00:00:00Z");
  const view = await renderPlugin({
    plugin: catalogPlugin,
    route: catalogRoutes.routes.systemDetail,
    routeParams: { systemId: "sys-1" },
    apis: [
      mockApi(CatalogApi, {
        getSystem: async () => ({
          id: "sys-1",
          name: "Checkout",
          description: null,
          metadata: null,
          createdAt: at,
          updatedAt: at,
        }),
        getSystemSituation: async () => ({
          systemId: "sys-1",
          evaluatedAt: at,
          status: "nodata",
          since: null,
          sinceEnvironmentId: null,
          environments: [],
          failing: [],
          response: { incidents: [], maintenances: [] },
          reach: { downstream: [], hiddenDownstreamCount: 0, statusPageComponents: [], failedSources: ["dependency"] },
          sections: [],
          coverage: {
            checkedSources: [],
            inaccessibleSources: [],
            failedSources: ["dependency", "healthcheck"],
            sourceLabels: { dependency: "dependencies", healthcheck: "health checks" },
          },
        }),
      }),
    ],
  });
  expect(
    await view.findByText(
      "Could not read dependencies and health checks. Problems may be missing here.",
      { selector: "[data-testid='situation-coverage-warning'] *" },
    ),
  ).toBeTruthy();
  expect(view.queryByText("Nothing depends on this system")).toBeNull();
});
