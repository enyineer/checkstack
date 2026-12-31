import "@checkstack/test-utils-frontend/setup";
import { describe, it } from "bun:test";
import { expectGateMatrix } from "@checkstack/test-utils-frontend";
import { problemsRoutes } from "@checkstack/problems-common";
import problemsPlugin from "./index";
import { routeAudiences } from "./route-audiences";

/**
 * The gate matrix: which persona may open which page, evaluated from the
 * plugin's own route gates without a browser. A changed gate fails here with
 * the whole matrix printed, so the change is deliberate.
 */
describe("Problems gates", () => {
  it("opens each page for the personas in route-audiences.ts", () => {
    expectGateMatrix({
      plugin: problemsPlugin,
      expected: routeAudiences,
      // The sidebar entry shows for the same personas that may open the page.
      nav: {
        viewer: [problemsRoutes.routes.list.id],
        guest: [],
      },
    });
  });
});
