import { describe, expect, it } from "bun:test";
import { defineDiagramExtension, HealthCheckDiagramSlot } from "./diagram-slot";

const context = (strategyId: string) => ({
  systemId: "s",
  configurationId: "c",
  strategyId,
  buckets: [],
});

describe("defineDiagramExtension", () => {
  const extension = defineDiagramExtension({
    plugin: { pluginId: "healthcheck-http" },
    id: "response-chart",
    strategyId: "http",
    component: () => null,
  });

  it("fills the diagram slot under the plugin's id", () => {
    expect(extension.id).toBe("healthcheck-http.response-chart");
    expect(extension.slot).toBe(HealthCheckDiagramSlot);
  });

  it("renders only for the named strategy of the plugin", () => {
    const render = extension.component as (
      props: ReturnType<typeof context>,
    ) => unknown;
    expect(render(context("healthcheck-http.http"))).toBeDefined();
    expect(render(context("healthcheck-http.other"))).toBeUndefined();
    expect(render(context("healthcheck-tls.http"))).toBeUndefined();
  });
});
