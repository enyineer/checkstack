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
import type { RegisteredAiTool } from "@checkstack/ai-backend";
import type { BuildingBlocksRegistry } from "../building-blocks";
import { renderToolNames } from "./tool-names";

export const GetBuildingBlocksInputSchema = z.object({
  dataSourceId: z
    .string()
    .optional()
    .describe(
      "Only describe this data source (e.g. metricstream.metric). Omit for everything.",
    ),
});
export type GetBuildingBlocksInput = z.infer<typeof GetBuildingBlocksInputSchema>;

/**
 * What a dashboard can be built from on THIS instance: the grid, every panel
 * type with its options schema, every registered data source with its query
 * schema and how to fill it, and every widget. Pure, so it is tested directly.
 */
export function describeBuildingBlocks({
  registry,
  dataSourceId,
  capabilities = [],
}: {
  registry: BuildingBlocksRegistry;
  dataSourceId?: string;
  /** Every capability on this instance, to name what each data source needs. */
  capabilities?: readonly CapabilityDefinition[];
}) {
  const byId = new Map(capabilities.map((c) => [c.id, c]));
  const dataSources = registry
    .dataSources()
    .filter((spec) => !dataSourceId || spec.dataSourceId === dataSourceId)
    .map((spec) => {
      const requirement = resolveDataSourceRequirement({ spec });
      return {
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
      // What a viewer must be allowed to do for this data source to return
      // data. For a public dashboard the Anonymous role must hold these (check
      // with {{tool:dashboards.getPublicAccessGaps}} before publishing).
      requiredCapabilities: requirement.capabilityIds.map((id) => ({
        id,
        title: byId.get(id)?.title ?? id,
        publicSafe: byId.get(id)?.publicSafe ?? false,
      })),
      };
    });
  if (dataSourceId) return { dataSources };

  return {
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
    visualizations: Object.values(BUILTIN_VISUALIZATION_SPECS).map((spec) => ({
      type: spec.visualizationId,
      label: resolveText(spec.label),
      description: resolveText(spec.description),
      useFor: spec.useFor,
      acceptsQueries: spec.acceptsQueries,
      renders: spec.accepts,
      defaultSize: spec.defaultSize,
      ...(spec.minSize ? { minSize: spec.minSize } : {}),
      optionsSchema: toJsonSchema(spec.optionsSchema, { io: "input" }),
    })),
    dataSources,
    widgets: {
      panelType: DASHBOARD_WIDGET_PANEL_TYPE,
      usage:
        'A widget panel has type "dashboards.widget", no queries and options { widgetId, height: "auto" }. Widgets show platform-wide sections and suit global/home dashboards.',
      available: registry.widgets().map((widget) => ({
        ...widget,
        title: resolveText(widget.title),
        description: resolveText(widget.description),
      })),
    },
    examplePanel: {
      id: "latency",
      type: BUILTIN_VISUALIZATION_SPECS.timeseries.visualizationId,
      title: "Latency",
      gridPos: { x: 0, y: 2, w: 12, h: 8 },
      queries: [
        {
          refId: "A",
          dataSourceId: "healthcheck.metrics",
          query: { configurationId: "", metric: "latencyAvg" },
        },
      ],
      options: { style: "line", unit: "ms" },
    },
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
    description:
      "Describe what dashboards can be built from: the 24-column grid, every panel type (visualization) with its options, every data source (health checks, metrics, logs, traces, SLOs, ...) with its query schema, an example query and which tools find the ids it needs, the capabilities a viewer needs for it (guests included), and the widgets for home dashboards. Call this before drafting a dashboard with {{tool:dashboards.propose}}.",
    effect: "read",
    input: GetBuildingBlocksInputSchema,
    requiredAccessRules: [
      dashboardsAccess.dashboard.read.qualifiedId,
    ],
    async execute({ input }) {
      return describeBuildingBlocks({
        registry,
        dataSourceId: input.dataSourceId,
        capabilities: getCapabilities(),
      });
    },
  };
}
