import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, mockApi, renderPlugin } from "@checkstack/test-utils-frontend";
import { CatalogApi } from "@checkstack/catalog-common";
import { DependencyApi, dependencyRoutes } from "@checkstack/dependency-common";
import plugin from "../index";

afterEach(() => cleanup());

const open = async (view: "map" | "list") => {
  const page = await renderPlugin({
    plugin,
    route: dependencyRoutes.routes.map,
    search: `view=${view}`,
    apis: [
      mockApi(CatalogApi, { listSystems: async () => ({ systems: [] }) }),
      mockApi(DependencyApi, { listDependencies: async () => ({ dependencies: [] }) }),
    ],
  });
  await page.findByRole("heading", { name: "Dependency map" });
  return page.container.querySelector("[data-fill-height]");
};

describe("DependencyMapPage", () => {
  it("gives the list the height of its rows, and the map the screen", async () => {
    // Regression: the list sat in a pane of one screen height, so a small
    // phone showed only its first rows.
    expect(await open("map")).not.toBeNull();
    cleanup();
    expect(await open("list")).toBeNull();
  });
});
