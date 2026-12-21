import { z } from "zod";
import { toJsonSchema } from "@checkstack/backend-api";
import { resolveText, type CapabilityDefinition } from "@checkstack/common";
import {
  BUILTIN_VISUALIZATION_SPECS,
  DASHBOARD_GRID_COLUMNS,
  DASHBOARD_MAX_PANELS,
  DASHBOARD_WIDGET_PANEL_TYPE,
  dashboardsAccess,
  resolveDataSourceRequirement } from "@checkstack/dashboards-common";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import type { BuildingBlocksRegistry } from "../building-blocks";
import { renderToolNames } from "./tool-names";

export const GetBuildingBlocksInputSchema = z.object({
  dataSourceId: z
    .string()
    .optional()
    .describe(
      "Describe this data source in full: query schema, an example query and how to fill it (e.g. metricstream.metric).",
    ),
  visualization: z
    .string()
    .optional()
    .describe(
      "Describe this panel type in full, with its options schema (e.g. dashboards.bargauge).",
    ),
});
export type GetBuildingBlocksInput = z.infer<typeof GetBuildingBlocksInputSchema>;

type VisualizationSpec =
  (typeof BUILTIN_VISUALIZATION_SPECS)[keyof typeof BUILTIN_VISUALIZATION_SPECS];

/** Option names with their allowed values, e.g. `style: line|area|bars`. */
function summarizeOptions({ spec }: { spec: VisualizationSpec }): string[] {
  const schema = toJsonSchema(spec.optionsSchema, { io: "input" }) as {
    properties?: Record<string, { enum?: unknown[]; type?: unknown }>;
  };
  return Object.entries(schema.properties ?? {}).map(([key, property]) =>
    property.enum ? `${key}: ${property.enum.join("|")}` : key,
  );
}

/** Resolves the capabilities a viewer needs for a data source, with titles. */
function capabilityResolver({
  capabilities,
}: {
  capabilities: readonly CapabilityDefinition[];
}) {
  const byId = new Map(capabilities.map((c) => [c.id, c]));
  return (spec: Parameters<typeof resolveDataSourceRequirement>[0]["spec"]) =>
    resolveDataSourceRequirement({ spec }).capabilityIds.map((id) => ({
      id,
      title: byId.get(id)?.title ?? id,
      publicSafe: byId.get(id)?.publicSafe ?? false,
    }));
}

/**
 * The full description of one data source and/or one panel type: query schema,
 * example and how to fill it, or the options schema. Pure, tested directly.
 */
export function describeBuildingBlockDetails({
  registry,
  dataSourceId,
  visualization,
  capabilities = [],
}: {
  registry: BuildingBlocksRegistry;
  dataSourceId?: string;
  visualization?: string;
  capabilities?: readonly CapabilityDefinition[];
}) {
  const requiredCapabilities = capabilityResolver({ capabilities });
  const vizSpecs = Object.values(BUILTIN_VISUALIZATION_SPECS);
  const dataSources = dataSourceId
    ? registry
        .dataSources()
        .filter((spec) => spec.dataSourceId === dataSourceId)
        .map((spec) => ({
          dataSourceId: spec.dataSourceId,
          label: resolveText(spec.label),
          description: resolveText(spec.description),
          produces: spec.produces,
          useFor: spec.ai.useFor,
          howToFill: renderToolNames(spec.ai.howToFill),
          requiredFields: spec.requiredFields,
          querySchema: toJsonSchema(spec.querySchema, { io: "input" }),
          exampleQuery: spec.ai.exampleQuery,
          recommendedVisualizations: spec.ai.visualizations,
          // What a viewer must be allowed to do for this data source to
          // return data. For a public dashboard the Anonymous role must hold
          // these (check with {{tool:dashboards.getPublicAccessGaps}}).
          requiredCapabilities: requiredCapabilities(spec),
        }))
    : undefined;
  const visualizations = visualization
    ? vizSpecs
        .filter((spec) => spec.visualizationId === visualization)
        .map((spec) => ({
          type: spec.visualizationId,
          label: resolveText(spec.label),
          description: resolveText(spec.description),
          useFor: spec.useFor,
          acceptsQueries: spec.acceptsQueries,
          renders: spec.accepts,
          defaultSize: spec.defaultSize,
          ...(spec.minSize ? { minSize: spec.minSize } : {}),
          optionsSchema: toJsonSchema(spec.optionsSchema, { io: "input" }),
        }))
    : undefined;
  const unknown = [
    ...(dataSources?.length === 0 ? [`data source "${dataSourceId}"`] : []),
    ...(visualizations?.length === 0 ? [`panel type "${visualization}"`] : []),
  ];
  return {
    ...(dataSources ? { dataSources } : {}),
    ...(visualizations ? { visualizations } : {}),
    ...(unknown.length > 0
      ? {
          notFound: `Unknown ${unknown.join(" and ")}. Call without arguments for the ids on this instance.`,
        }
      : {}),
  };
}

/**
 * What a dashboard can be built from on THIS instance, as a compact overview:
 * the grid, every panel type with its option names, every data source and
 * every widget. It must reach a model whole: the full catalogue with every
 * schema was larger than the per-result budget and got cut, so the schemas come
 * from {@link describeBuildingBlockDetails}. Pure, so it is tested directly.
 */
export function describeBuildingBlocks({
  registry,
  capabilities = [],
}: {
  registry: BuildingBlocksRegistry;
  /** Every capability on this instance, to name what each data source needs. */
  capabilities?: readonly CapabilityDefinition[];
}) {
  const requiredCapabilities = capabilityResolver({ capabilities });
  const vizSpecs = Object.values(BUILTIN_VISUALIZATION_SPECS);

  return {
    howToUse:
      "This is the overview. Call again with visualization (a type below) for its full options schema, or dataSourceId for its query schema, an example query and how to find the ids it needs. Options left out take their defaults.",
    grid: {
      columns: DASHBOARD_GRID_COLUMNS,
      rowHeightPx: 30,
      maxPanels: DASHBOARD_MAX_PANELS,
      rules:
        "gridPos {x,y,w,h}: x+w <= 24, panels must not overlap, y grows downward. Common widths: 24 (full), 12 (half), 8 (third), 6 (quarter).",
    },
    thresholds: {
      colours:
        "Threshold colours are statuses: ok = up, warn = degraded, down = down, muted = neutral (no status). info and the other values also render neutral.",
      example: {
        mode: "absolute",
        base: "ok",
        steps: [
          { value: 70, color: "warn" },
          { value: 90, color: "down" },
        ],
      },
    },
    visualizations: vizSpecs.map((spec) => ({
      type: spec.visualizationId,
      label: resolveText(spec.label),
      description: resolveText(spec.description),
      useFor: spec.useFor,
      acceptsQueries: spec.acceptsQueries,
      renders: spec.accepts,
      defaultSize: spec.defaultSize,
      options: summarizeOptions({ spec }),
    })),
    dataSources: registry.dataSources().map((spec) => ({
      dataSourceId: spec.dataSourceId,
      label: resolveText(spec.label),
      useFor: spec.ai.useFor,
      produces: spec.produces,
      requiredFields: spec.requiredFields,
      recommendedVisualizations: spec.ai.visualizations,
      requiredCapabilities: requiredCapabilities(spec),
    })),
    widgets: {
      panelType: DASHBOARD_WIDGET_PANEL_TYPE,
      usage:
        'A widget panel has type "dashboards.widget", no queries and options { widgetId, height: "auto" }. Widgets show platform-wide sections and suit global dashboards.',
      available: registry.widgets().map((widget) => ({
        widgetId: widget.widgetId,
        title: resolveText(widget.title),
        description: resolveText(widget.description),
        defaultSize: widget.defaultSize,
      })),
    },
    // Built from a registered data source's own guide, never a hard-coded id:
    // absent when no installed plugin contributes a time-series source.
    examplePanel: examplePanelFor({ registry }),
  };
}

/** `dashboards.getBuildingBlocks` - discovery for dashboard drafting. */
export function createGetBuildingBlocksTool({
  registry,
  getCapabilities = () => [],
}: {
  registry: BuildingBlocksRegistry;
  getCapabilities?: () => CapabilityDefinition[];
}): RegisteredAiTool<GetBuildingBlocksInput, unknown> {
  return {
    name: "dashboards.getBuildingBlocks",
    title: "Get dashboard building blocks",
    description:
      "Describe what dashboards can be built from. Without arguments: an overview of the 24-column grid, every panel type (visualization) with its option names, every data source (health checks, metrics, logs, traces, SLOs, ...), the capabilities a viewer needs for it (guests included), and the widgets (platform-wide sections) for global dashboards. Pass dataSourceId for a data source's query schema, an example query and which tools find the ids it needs, or visualization for a panel type's full options schema. Call this before drafting a dashboard with {{tool:dashboards.propose}}.",
    effect: "read",
    input: GetBuildingBlocksInputSchema,
    requiredAccessRules: [
      dashboardsAccess.dashboard.read.qualifiedId,
    ],
    async execute({ input }) {
      const capabilities = getCapabilities();
      if (input.dataSourceId || input.visualization) {
        return describeBuildingBlockDetails({
          registry,
          dataSourceId: input.dataSourceId,
          visualization: input.visualization,
          capabilities,
        });
      }
      return describeBuildingBlocks({ registry, capabilities });
    },
  };
}

/** A valid example time-series panel from the first registered time-series data source. */
function examplePanelFor({ registry }: { registry: BuildingBlocksRegistry }) {
  const source = registry
    .dataSources()
    .find((spec) => spec.produces.includes("timeseries"));
  if (!source) return;
  return {
    id: "example",
    type: BUILTIN_VISUALIZATION_SPECS.timeseries.visualizationId,
    title: resolveText(source.label),
    gridPos: { x: 0, y: 2, w: 12, h: 8 },
    queries: [
      { refId: "A", dataSourceId: source.dataSourceId, query: source.ai.exampleQuery },
    ],
    options: { style: "line" },
  };
}
