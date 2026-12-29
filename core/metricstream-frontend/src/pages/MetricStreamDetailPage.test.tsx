import "@checkstack/test-utils-frontend/setup";
import { act, cleanup, mockApi, renderPlugin, typeInto } from "@checkstack/test-utils-frontend";
import { afterEach, expect, it } from "bun:test";
import { MetricstreamApi, metricstreamRoutes, MetricStreamConfigSchema } from "@checkstack/metricstream-common";
import metricstreamPlugin from "../index";

afterEach(cleanup);

it("keeps the typed settings when a refresh of the stream fails", async () => {
  let backendDown = false;
  let reads = 0;
  const view = await renderPlugin({
    plugin: metricstreamPlugin,
    route: metricstreamRoutes.routes.detail,
    routeParams: { streamId: "s1" },
    search: "?tab=settings",
    apis: [
      mockApi(MetricstreamApi, {
        getStream: async () => {
          reads++;
          if (backendDown) throw new Error("backend down");
          return {
            id: "s1",
            name: "Checkout",
            description: null,
            environmentId: null,
            config: MetricStreamConfigSchema.parse({}),
            createdAt: new Date("2026-01-01T00:00:00Z"),
            updatedAt: new Date("2026-01-01T00:00:00Z"),
          };
        },
      }),
    ],
  });
  typeInto({ element: await view.findByLabelText(/^Name/), value: "Typed for a long time" });

  backendDown = true;
  const before = reads;
  await act(async () => {
    await view.refetchAll();
    // The page hears of the failure a moment later.
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(reads).toBeGreaterThan(before);
  expect((view.getByLabelText(/^Name/) as HTMLInputElement).value).toBe("Typed for a long time");
});
