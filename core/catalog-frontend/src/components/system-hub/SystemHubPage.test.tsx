import "@checkstack/test-utils-frontend/setup";
import { act, fireEvent, waitFor } from "@testing-library/react";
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
  // The page also shows the state of the system, so it says that it is old.
  expect(view.getByText("Could not refresh this system.")).toBeTruthy();
});

it("keeps what is typed while a save of the settings runs", async () => {
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const stored = {
    id: "sys-1",
    name: "Checkout",
    description: null as string | null,
    metadata: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  };
  const view = await renderPlugin({
    plugin: catalogPlugin,
    route: catalogRoutes.routes.systemTab,
    routeParams: { systemId: "sys-1", tab: "settings" },
    apis: [
      mockApi(CatalogApi, {
        getSystem: async () => ({ ...stored }),
        updateSystem: async ({ data }) => {
          await held;
          stored.name = data.name ?? stored.name;
          return { ...stored };
        },
      }),
    ],
  });
  const name = async () => (await view.findByLabelText(/^Name/)) as HTMLInputElement;
  typeInto({ element: await name(), value: "Sent" });
  fireEvent.click(await view.findByRole("button", { name: "Save changes" }));
  await waitFor(() =>
    expect(view.calls.some((call) => call.procedure === "updateSystem")).toBe(true),
  );
  typeInto({ element: await name(), value: "Typed meanwhile" });
  await act(async () => {
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(stored.name).toBe("Sent");
  expect((await name()).value).toBe("Typed meanwhile");
  // It is not saved, so leaving the page still asks, also after more typing.
  const leavingAsks = () =>
    !globalThis.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  expect(leavingAsks()).toBe(true);
  typeInto({ element: await name(), value: "Typed even more" });
  expect(leavingAsks()).toBe(true);

  // Once that is saved too, nothing is left to ask about.
  fireEvent.click(await view.findByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(stored.name).toBe("Typed even more"));
  await waitFor(() => expect(leavingAsks()).toBe(false));
});
