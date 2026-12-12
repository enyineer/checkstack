import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  BUILTIN_VISUALIZATION_SPECS,
  checkDataSourceSpec,
  defineDashboardDataSourceSpec,
  defineVisualizationSpec,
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

describe("type level: shapes are checked against their schema", () => {
  it("rejects an example query field the query schema does not have", () => {
    defineDashboardDataSourceSpec({
      pluginMetadata: { pluginId: "demo" },
      id: "things",
      label: "Things",
      description: "Demo data source",
      produces: ["timeseries"],
      querySchema: Query,
      requiredFields: ["streamId"],
      requiredCapabilities: [],
      ai: {
        useFor: "demo",
        howToFill: "streamId from somewhere",
        // @ts-expect-error `stream` is not a field of the query (it is `streamId`)
        exampleQuery: { stream: "s1" },
        visualizations: ["dashboards.timeseries"],
      },
    });
    expect(true).toBe(true);
  });

  it("rejects visualization default options the options schema does not accept", () => {
    const base = {
      id: "notes",
      visualizationId: "demo.notes",
      label: "Notes",
      description: "Notes",
      acceptsQueries: false,
      accepts: [],
      defaultSize: { w: 4, h: 4 },
      optionsSchema: z.object({ markdown: z.string().default("") }),
      useFor: "notes",
    };
    expect(defineVisualizationSpec({ ...base, defaultOptions: {} }).defaultOptions).toEqual({});
    // @ts-expect-error `markdown` must be a string
    defineVisualizationSpec({ ...base, defaultOptions: { markdown: 1 } });
    // @ts-expect-error `title` is not an option of this visualization
    defineVisualizationSpec({ ...base, defaultOptions: { title: "x" } });
  });

  it("every built-in visualization's default options parse with its schema", () => {
    for (const spec of Object.values(BUILTIN_VISUALIZATION_SPECS)) {
      expect(spec.optionsSchema.safeParse(spec.defaultOptions).success).toBe(true);
    }
  });
});
