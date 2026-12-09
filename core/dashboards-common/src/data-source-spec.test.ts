import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  checkDataSourceSpec,
  defineDashboardDataSourceSpec,
  type DashboardDataSourceSpec,
} from "./building-blocks";

const Query = z.object({ streamId: z.string().default("s1") });

const valid = defineDashboardDataSourceSpec<z.infer<typeof Query>>({
  pluginMetadata: { pluginId: "demo" },
  id: "things",
  label: "Things",
  description: "Demo data source",
  produces: ["timeseries"],
  querySchema: Query,
  requiredFields: ["streamId"],
  requiredCapabilities: ["demo.view"],
  ai: {
    useFor: "demo",
    howToFill: "streamId from somewhere",
    exampleQuery: { streamId: "s1" },
    visualizations: ["dashboards.timeseries"],
  },
});

describe("checkDataSourceSpec: requiredCapabilities", () => {
  it("accepts a spec that declares its capabilities (an empty list included)", () => {
    expect(checkDataSourceSpec({ spec: valid })).toEqual([]);
    expect(
      checkDataSourceSpec({ spec: { ...valid, requiredCapabilities: [] } }),
    ).toEqual([]);
  });

  it("rejects a spec that does not declare requiredCapabilities", () => {
    const stale = {
      ...valid,
      requiredCapabilities: undefined,
    } as unknown as DashboardDataSourceSpec<z.infer<typeof Query>>;
    const problems = checkDataSourceSpec({ spec: stale });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("requiredCapabilities");
  });
});
