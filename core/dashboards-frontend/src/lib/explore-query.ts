import { loadErrorText, resolveText } from "@checkstack/common";
import type {
  DashboardDataSourceMetadata,
  DashboardVisualizationMetadata,
  ExploreQuerySeed,
  Panel,
} from "@checkstack/dashboards-common";

/** Panel id of the single panel the ad-hoc query page edits. */
export const EXPLORE_PANEL_ID = "explore";

type DataSourceLike = Pick<
  DashboardDataSourceMetadata,
  "id" | "produces" | "normalizeQuery" | "defaultQuery" | "label"
>;
type VisualizationLike = Pick<
  DashboardVisualizationMetadata,
  | "id"
  | "accepts"
  | "acceptsQueries"
  | "chrome"
  | "defaultOptions"
  | "defaultSize"
  | "order"
>;

/**
 * The visualization a seeded query opens in: the log list for a log-lines
 * query, otherwise the first (by order) query visualization that renders a
 * frame kind the data source produces.
 */
export function pickVisualization({
  dataSource,
  query,
  visualizations,
}: {
  dataSource: DataSourceLike;
  query: Record<string, unknown>;
  visualizations: readonly VisualizationLike[];
}): VisualizationLike | undefined {
  const candidates = visualizations
    .filter((v) => v.acceptsQueries && v.chrome !== "none")
    .toSorted((a, b) => (a.order ?? 100) - (b.order ?? 100));
  if (query.mode === "events" || query.mode === "traces") {
    const kind = query.mode === "events" ? "logs" : "table";
    const exact = candidates.find((v) => v.accepts.includes(kind));
    if (exact) return exact;
  }
  return (
    candidates.find((v) =>
      v.accepts.some((kind) => dataSource.produces.includes(kind)),
    ) ?? candidates[0]
  );
}

/**
 * The single panel of the ad-hoc query page, built from a seed. The query is
 * normalized by its own data source (untrusted URL input is reduced to the
 * data source's schema with its defaults).
 */
export function seedPanel({
  seed,
  dataSource,
  visualizations,
}: {
  seed: ExploreQuerySeed;
  dataSource: DataSourceLike;
  visualizations: readonly VisualizationLike[];
}): Panel {
  const query =
    Object.keys(seed.query).length > 0
      ? dataSource.normalizeQuery(seed.query)
      : dataSource.defaultQuery({ systemId: seed.systemId ?? "" });
  const visualization = pickVisualization({
    dataSource,
    query,
    visualizations,
  });
  return {
    id: EXPLORE_PANEL_ID,
    type: visualization?.id ?? "dashboards.timeseries",
    title: resolveText(dataSource.label),
    gridPos: {
      x: 0,
      y: 0,
      w: visualization?.defaultSize.w ?? 12,
      h: visualization?.defaultSize.h ?? 8,
    },
    queries: [
      {
        refId: "A",
        dataSourceId: dataSource.id,
        query,
        hidden: false,
        ...(seed.systemId ? { systemId: seed.systemId } : {}),
      },
    ],
    options: { ...visualization?.defaultOptions },
  };
}

/** Whether the panel can be saved: every visible query names a system. */
export function isSavablePanel({ panel }: { panel: Panel }): boolean {
  return (
    panel.queries.length > 0 &&
    panel.queries.every((query) => query.hidden || Boolean(query.systemId))
  );
}

/**
 * What the reader has to do before the panel can go to a new dashboard, or
 * undefined when it can. Shown next to the button: a grayed-out button alone
 * does not say why.
 */
export function saveBlocker({
  panel,
  systems,
  loadFailed = false,
}: {
  panel: Panel;
  /** The systems to pick from, once they are known. */
  systems: readonly unknown[] | undefined;
  /** The systems could not be read, so there is nothing to pick from. */
  loadFailed?: boolean;
}): string | undefined {
  if (isSavablePanel({ panel })) return undefined;
  if (loadFailed) return `${loadErrorText({ thing: "the systems" })} Reload the page.`;
  return systems?.length === 0
    ? "Add a system first. A chart needs one."
    : "Pick a system to save this chart.";
}

/**
 * The system a new dashboard holding this panel belongs to: the queries'
 * common system when there is exactly one, else none (a global dashboard).
 */
export function panelSystemId({ panel }: { panel: Panel }): string | undefined {
  const ids = new Set(
    panel.queries.map((query) => query.systemId).filter(Boolean),
  );
  return ids.size === 1 ? [...ids][0] : undefined;
}

/**
 * A fresh explorer (no seed) opens on a system instead of an empty prompt:
 * the first query that names no system gets `systemId`, with the data
 * source's default query for it. A panel that already names a system (a seeded
 * link, or the user's pick) is returned unchanged.
 */
export function withDefaultSystem({
  panel,
  systemId,
  dataSource,
}: {
  panel: Panel;
  systemId: string;
  dataSource: Pick<DashboardDataSourceMetadata, "defaultQuery">;
}): Panel {
  const [first, ...rest] = panel.queries;
  if (!first || first.systemId) return panel;
  return {
    ...panel,
    queries: [
      {
        ...first,
        systemId,
        query: dataSource.defaultQuery({ systemId }),
      },
      ...rest,
    ],
  };
}
