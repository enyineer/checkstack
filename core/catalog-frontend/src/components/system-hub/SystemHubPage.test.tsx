import "@checkstack/test-utils-frontend/setup";
import { act } from "@testing-library/react";
import { cleanup, mockApi, renderPlugin, typeInto } from "@checkstack/test-utils-frontend";
import { afterEach, expect, it } from "bun:test";
import { CatalogApi, catalogRoutes } from "@checkstack/catalog-common";
import { catalogPlugin } from "../../index";

afterEach(cleanup);

it("keeps what is typed in the settings when a refresh of the system fails", async () => {
  let backendDown = false;
  const view = await renderPlugin({
    plugin: catalogPlugin,
    route: catalogRoutes.routes.systemTab,
    routeParams: { systemId: "sys-1", tab: "settings" },
    apis: [
      mockApi(CatalogApi, {
        getSystem: async () => {
          if (backendDown) throw new Error("backend down");
          return {
            id: "sys-1",
            name: "Checkout",
            description: null,
            metadata: null,
            createdAt: new Date("2026-01-01T00:00:00Z"),
            updatedAt: new Date("2026-01-01T00:00:00Z"),
          };
        },
      }),
    ],
  });
  typeInto({ element: await view.findByLabelText(/^Name/), value: "Typed for a long time" });

  backendDown = true;
  await act(async () => {
    await view.refetchAll();
    // The page hears of the failure a moment later.
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect((view.getByLabelText(/^Name/) as HTMLInputElement).value).toBe("Typed for a long time");
});
