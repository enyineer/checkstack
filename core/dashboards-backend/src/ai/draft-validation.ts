import { resolveText } from "@checkstack/common";
import { z } from "zod";
import {
  BUILTIN_VISUALIZATION_SPECS,
  DASHBOARD_GRID_COLUMNS,
  DASHBOARD_WIDGET_PANEL_TYPE,
  migrateStoredDocument,
  WidgetPanelOptionsSchema,
  type DashboardVisualizationSpec,
  type Panel,
} from "@checkstack/dashboards-common";
import {
  parseStoredQuery,
  type BuildingBlocksRegistry,
} from "../building-blocks";
import { renderToolNames } from "./tool-names";

/**
 * Pure validation of an AI-drafted dashboard against the building blocks
 * registered on this instance. Errors block the proposal; warnings are shown
 * with it (they flag drafts that would work but read badly).
 */

export interface DraftIssue {
  /** Where, e.g. `panels[2].queries[0].query.metricName`. */
  path: string;
  message: string;
}

export interface DraftValidation {
  errors: DraftIssue[];
  warnings: DraftIssue[];
}

const VISUALIZATIONS: Record<string, DashboardVisualizationSpec> =
  Object.fromEntries(
    Object.values(BUILTIN_VISUALIZATION_SPECS).map((spec) => [
      spec.visualizationId,
      spec,
    ]),
  );

/** Panel types an agent may use: the built-in visualizations and widgets. */
export function knownPanelTypes(): string[] {
  return [...Object.keys(VISUALIZATIONS), DASHBOARD_WIDGET_PANEL_TYPE];
}

/** Smallest readable size of a card panel with data. */
const MIN_DATA_PANEL = { w: 3, h: 3 };

function zodIssues({
  error,
  prefix,
}: {
  error: z.ZodError;
  prefix: string;
}): DraftIssue[] {
  return error.issues.map((issue) => ({
    path: [prefix, ...issue.path.map(String)].join("."),
    message: issue.message,
  }));
}

/** Keys the agent sent that the schema does not know (they would be dropped). */
function unknownKeys({
  schema,
  value,
}: {
  schema: z.ZodType;
  value: Record<string, unknown>;
}): string[] {
  if (!(schema instanceof z.ZodObject)) return [];
  const known = new Set(Object.keys(schema.shape));
  return Object.keys(value).filter((key) => !known.has(key));
}

function overlaps(a: Panel["gridPos"], b: Panel["gridPos"]): boolean {
  return (
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  );
}

function validateQueries({
  panel,
  path,
  viz,
  dashboardSystemId,
  registry,
  errors,
  warnings,
}: {
  panel: Panel;
  path: string;
  viz: DashboardVisualizationSpec;
  dashboardSystemId: string | null;
  registry: BuildingBlocksRegistry;
  errors: DraftIssue[];
  warnings: DraftIssue[];
}): void {
  if (panel.queries.length === 0) {
    warnings.push({
      path: `${path}.queries`,
      message: `"${resolveText(viz.label)}" panel has no queries, so it shows no data. Add a query (see dashboards_getBuildingBlocks for data sources).`,
    });
    return;
  }
  const refIds = new Set<string>();
  for (const [qi, query] of panel.queries.entries()) {
    const qPath = `${path}.queries[${qi}]`;
    if (refIds.has(query.refId)) {
      errors.push({ path: `${qPath}.refId`, message: `Duplicate refId "${query.refId}" in this panel; use A, B, C, ...` });
    }
    refIds.add(query.refId);

    const source = registry.getDataSource(query.dataSourceId);
    if (!source) {
      const ids = registry.dataSources().map((s) => s.dataSourceId);
      errors.push({
        path: `${qPath}.dataSourceId`,
        message: `Unknown data source "${query.dataSourceId}". Available: ${ids.join(", ") || "none"}.`,
      });
      continue;
    }
    if (dashboardSystemId === null && !query.systemId) {
      errors.push({
        path: `${qPath}.systemId`,
        message: "This dashboard has no system, so every query needs its own systemId (find it with catalog_listSystems).",
      });
    }
    const current = parseStoredQuery({ spec: source, query: query.query });
    const parsed = source.querySchema.safeParse(current);
    if (!parsed.success) {
      errors.push(...zodIssues({ error: parsed.error, prefix: `${qPath}.query` }));
      continue;
    }
    for (const key of unknownKeys({ schema: source.querySchema, value: current })) {
      warnings.push({
        path: `${qPath}.query.${key}`,
        message: `"${key}" is not a field of ${source.dataSourceId} and is ignored.`,
      });
    }
    const missing = source.requiredFields.filter((field) => {
      const value = parsed.data[field];
      return value === undefined || value === null || value === "";
    });
    if (missing.length > 0) {
      errors.push({
        path: `${qPath}.query`,
        message: `${source.dataSourceId} needs ${missing.map((f) => `"${f}"`).join(" and ")}. ${renderToolNames(source.ai.howToFill)}`,
      });
    }
    if (!source.produces.some((kind) => viz.accepts.includes(kind))) {
      warnings.push({
        path: qPath,
        message: `${source.dataSourceId} produces ${source.produces.join("/")} data, which "${resolveText(viz.label)}" does not render well. Better: ${source.ai.visualizations.join(", ")}.`,
      });
    }
  }
}

function validatePanelBody({
  panel,
  path,
  dashboardSystemId,
  registry,
  errors,
  warnings,
}: {
  panel: Panel;
  path: string;
  dashboardSystemId: string | null;
  registry: BuildingBlocksRegistry;
  errors: DraftIssue[];
  warnings: DraftIssue[];
}): void {
  if (panel.type === DASHBOARD_WIDGET_PANEL_TYPE) {
    const options = WidgetPanelOptionsSchema.safeParse(panel.options);
    if (!options.success) {
      errors.push(...zodIssues({ error: options.error, prefix: `${path}.options` }));
      return;
    }
    if (panel.queries.length > 0) {
      errors.push({ path: `${path}.queries`, message: "Widget panels fetch their own data; remove the queries." });
    }
    const widgetIds = registry.widgets().map((w) => w.widgetId);
    if (options.data.widgetId === "") {
      errors.push({ path: `${path}.options.widgetId`, message: `Set options.widgetId to one of: ${widgetIds.join(", ")}.` });
    } else if (!registry.getWidget(options.data.widgetId)) {
      warnings.push({
        path: `${path}.options.widgetId`,
        message: `"${options.data.widgetId}" is not a known widget (known: ${widgetIds.join(", ")}); it renders nothing unless a frontend plugin provides it.`,
      });
    }
    return;
  }

  const viz = VISUALIZATIONS[panel.type];
  if (!viz) {
    errors.push({ path: `${path}.type`, message: `Unknown panel type "${panel.type}". Use one of: ${knownPanelTypes().join(", ")}.` });
    return;
  }
  const currentOptions = migrateStoredDocument({
    document: panel.options,
    versioning: { version: viz.optionsVersion, migrations: viz.optionsMigrations },
  });
  const options = viz.optionsSchema.safeParse(currentOptions);
  if (!options.success) {
    errors.push(...zodIssues({ error: options.error, prefix: `${path}.options` }));
  }
  for (const key of unknownKeys({ schema: viz.optionsSchema, value: currentOptions })) {
    warnings.push({ path: `${path}.options.${key}`, message: `"${key}" is not an option of ${viz.visualizationId} and is ignored.` });
  }
  if (!viz.acceptsQueries) {
    if (panel.queries.length > 0) {
      errors.push({ path: `${path}.queries`, message: `"${resolveText(viz.label)}" panels take no queries; remove them.` });
    }
    if (viz.id === "section" && panel.title.trim() === "") {
      warnings.push({ path: `${path}.title`, message: "A section header shows its title; set one." });
    }
    return;
  }
  if (panel.gridPos.w < MIN_DATA_PANEL.w || panel.gridPos.h < MIN_DATA_PANEL.h) {
    warnings.push({
      path: `${path}.gridPos`,
      message: `${panel.gridPos.w}x${panel.gridPos.h} is too small to read; use at least ${viz.defaultSize.w}x${viz.defaultSize.h} (the default) or ${MIN_DATA_PANEL.w}x${MIN_DATA_PANEL.h}.`,
    });
  }
  validateQueries({ panel, path, viz, dashboardSystemId, registry, errors, warnings });
}

/**
 * Validate a drafted panel list. `dashboardSystemId` is the dashboard's own
 * system (null for a global dashboard, whose queries must each name one).
 */
export function validateDashboardDraft({
  panels,
  dashboardSystemId,
  registry,
}: {
  panels: Panel[];
  dashboardSystemId: string | null;
  registry: BuildingBlocksRegistry;
}): DraftValidation {
  const errors: DraftIssue[] = [];
  const warnings: DraftIssue[] = [];

  const ids = new Set<string>();
  for (const [index, panel] of panels.entries()) {
    const path = `panels[${index}]`;
    if (ids.has(panel.id)) {
      errors.push({ path: `${path}.id`, message: `Duplicate panel id "${panel.id}".` });
    }
    ids.add(panel.id);
    if (panel.gridPos.x + panel.gridPos.w > DASHBOARD_GRID_COLUMNS) {
      errors.push({
        path: `${path}.gridPos`,
        message: `x + w = ${panel.gridPos.x + panel.gridPos.w} exceeds the ${DASHBOARD_GRID_COLUMNS}-column grid.`,
      });
    }
    validatePanelBody({ panel, path, dashboardSystemId, registry, errors, warnings });
  }

  for (let i = 0; i < panels.length; i++) {
    for (let j = i + 1; j < panels.length; j++) {
      if (overlaps(panels[i].gridPos, panels[j].gridPos)) {
        errors.push({
          path: `panels[${j}].gridPos`,
          message: `Panel "${panels[j].id}" overlaps panel "${panels[i].id}". Place it beside it (x) or below it (y >= ${panels[i].gridPos.y + panels[i].gridPos.h}).`,
        });
      }
    }
  }

  return { errors, warnings };
}

const PREVIEW_MAX_ROWS = 80;
const PANEL_MARKS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/**
 * A text picture of the grid: one character per column, one line per row,
 * each panel drawn with its letter - so a reviewer (and the model) can see the
 * layout without rendering it.
 */
export function renderLayoutPreview({ panels }: { panels: Panel[] }): string {
  if (panels.length === 0) return "(no panels)";
  const bottom = Math.min(
    PREVIEW_MAX_ROWS,
    Math.max(...panels.map((p) => p.gridPos.y + p.gridPos.h)),
  );
  const rows = Array.from({ length: bottom }, () =>
    Array.from({ length: DASHBOARD_GRID_COLUMNS }, () => "."),
  );
  const legend: string[] = [];
  for (const [index, panel] of panels.entries()) {
    const mark = PANEL_MARKS[index % PANEL_MARKS.length];
    const { x, y, w, h } = panel.gridPos;
    for (let row = y; row < Math.min(y + h, bottom); row++) {
      for (let col = x; col < Math.min(x + w, DASHBOARD_GRID_COLUMNS); col++) {
        rows[row][col] = mark;
      }
    }
    const kind =
      panel.type === DASHBOARD_WIDGET_PANEL_TYPE
        ? `widget ${String(panel.options.widgetId ?? "")}`
        : panel.type.replace(/^dashboards\./, "");
    legend.push(`${mark} = ${panel.title || "(untitled)"} [${kind}] ${w}x${h} at (${x},${y})`);
  }
  const grid = rows.map((cols) => cols.join("")).join("\n");
  return `${grid}\n\n${legend.join("\n")}`;
}
