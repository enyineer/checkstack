import { createExtensionPoint } from "@checkstack/backend-api";
import type {
  DashboardSnapshotReader,
  DashboardWidgetSnapshotReader,
} from "./snapshots";
import {
  checkDataSourceSpec,
  type DashboardDataSourceSpec,
  type DashboardWidgetSpec,
  type DataSourceQuery,
} from "@checkstack/dashboards-common";

/** A data source block: the shared spec plus, optionally, its wall-screen snapshot reader. */
export type DashboardDataSourceBlock<Q extends DataSourceQuery = DataSourceQuery> =
  DashboardDataSourceSpec<Q> & {
    /**
     * Lets a dashboard wall link show this data source: the server resolves
     * the query once, AS THE LINK'S CREATOR, and serves frames to every screen.
     * Without it the panel renders as "Not available on wall screens".
     */
    snapshot?: DashboardSnapshotReader<Q>;
  };

/** A widget block: the shared spec plus, optionally, its wall-screen snapshot reader. */
export type DashboardWidgetBlock = DashboardWidgetSpec & {
  /** Same as {@link DashboardDataSourceBlock.snapshot}, for a home section placed on a dashboard. */
  snapshot?: DashboardWidgetSnapshotReader;
};

export type DashboardBlockDefinition =
  | DashboardDataSourceBlock<DataSourceQuery>
  | DashboardWidgetBlock;

/**
 * Lets plugins describe their dashboard building blocks to the backend, so AI
 * agents can discover them (`dashboards.getBuildingBlocks`) and drafted
 * dashboards are validated against them (`dashboards.propose`).
 *
 * ONE call registers a block: the shared spec (the frontend renders the same
 * spec, which lives in the owning plugin's `*-common` package) and its optional
 * `snapshot` reader. A block with a `dataSourceId` is a data source; one with a
 * `widgetId` is a widget. Registration is buffered, so load order does not
 * matter.
 *
 * @example
 * ```ts
 * env
 *   .getExtensionPoint(dashboardBlockExtensionPoint)
 *   .register({ ...sloObjectivesDataSourceSpec, snapshot: sloObjectivesSnapshotReader });
 * ```
 */
export interface DashboardBlockExtensionPoint {
  register<Q extends DataSourceQuery>(
    block: DashboardDataSourceBlock<Q> | DashboardWidgetBlock,
  ): void;
}

/**
 * Register a dashboard building block (a data source or widget) so AI agents
 * can discover it and drafted dashboards are validated.
 */
export const dashboardBlockExtensionPoint =
  createExtensionPoint<DashboardBlockExtensionPoint>("dashboards.block");

/** A data source block erased for the registries (see {@link eraseDataSourceBlock}). */
export interface ErasedDataSourceBlock {
  spec: DashboardDataSourceSpec;
  reader?: DashboardSnapshotReader;
}

/**
 * Erase a data source block's query type for the registries, keeping every
 * part of it checked against `Q` up to here. The erased snapshot reader parses
 * the stored query with the block's own `querySchema` before calling the typed
 * reader, so the reader only ever sees a `Q`.
 */
export function eraseDataSourceBlock<Q extends DataSourceQuery>(
  block: DashboardDataSourceBlock<Q>,
): ErasedDataSourceBlock {
  const { snapshot, querySchema, requiredFields, ai, ...rest } = block;
  const spec: DashboardDataSourceSpec = {
    ...rest,
    querySchema,
    requiredFields: [...requiredFields],
    ai,
  };
  if (!snapshot) return { spec };
  const reader: DashboardSnapshotReader = {
    read: ({ query, ...args }) =>
      snapshot.read({ ...args, query: querySchema.parse(query) }),
  };
  return { spec, reader };
}

/** The data sources and widgets registered on this instance. */
export interface BuildingBlocksRegistry {
  registerDataSource(spec: DashboardDataSourceSpec): void;
  registerWidget(spec: DashboardWidgetSpec): void;
  dataSources(): DashboardDataSourceSpec[];
  widgets(): DashboardWidgetSpec[];
  getDataSource(id: string): DashboardDataSourceSpec | undefined;
  getWidget(id: string): DashboardWidgetSpec | undefined;
}

export function createBuildingBlocksRegistry(): BuildingBlocksRegistry {
  const dataSources = new Map<string, DashboardDataSourceSpec>();
  const widgets = new Map<string, DashboardWidgetSpec>();
  return {
    registerDataSource(spec) {
      const problems = checkDataSourceSpec({ spec });
      if (problems.length > 0) {
        throw new Error(
          `Dashboard data source ${spec.dataSourceId} is inconsistent: ${problems.join("; ")}`,
        );
      }
      if (dataSources.has(spec.dataSourceId)) {
        throw new Error(`Dashboard data source ${spec.dataSourceId} is already registered`);
      }
      dataSources.set(spec.dataSourceId, spec);
    },
    registerWidget(spec) {
      if (widgets.has(spec.widgetId)) {
        throw new Error(`Dashboard widget ${spec.widgetId} is already registered`);
      }
      widgets.set(spec.widgetId, spec);
    },
    dataSources: () => [...dataSources.values()],
    widgets: () => [...widgets.values()],
    getDataSource: (id) => dataSources.get(id),
    getWidget: (id) => widgets.get(id),
  };
}

/**
 * The core widgets (`DashboardSlot` sections rendered by the core
 * `dashboard-frontend` package, which has no backend of its own). Nothing
 * places them automatically: anyone may add them to a dashboard. Plugins with
 * a backend register their own widgets through the extension point.
 */
export const CORE_DASHBOARD_WIDGETS: DashboardWidgetSpec[] = [
  {
    widgetId: "dashboard.welcome",
    title: "Welcome",
    description:
      "Welcome tip, queue-lag alert and the getting-started checklist. Best as the first, full-width row of a global dashboard.",
    defaultSize: { w: 24, h: 6 },
  },
  {
    widgetId: "dashboard.system-health",
    title: "System health",
    description:
      "Fleet health overview of every system the viewer can see, with the systems that need attention. Suits a global overview dashboard.",
    defaultSize: { w: 24, h: 14 },
  },
  {
    widgetId: "dashboard.recent-activity",
    title: "Recent activity",
    description: "Live feed of health-check runs as they complete.",
    defaultSize: { w: 24, h: 11 },
  },
];
