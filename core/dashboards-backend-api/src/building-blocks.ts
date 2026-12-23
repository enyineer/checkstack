import { pluginMetadata } from "@checkstack/dashboards-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import type {
  DashboardDataSourceSpec,
  DashboardWidgetSpec,
  DataSourceQuery,
} from "@checkstack/dashboards-common";
import type {
  DashboardSnapshotReader,
  DashboardWidgetSnapshotReader,
} from "./snapshots";

/** A data source block: the shared spec plus, optionally, its wall-screen snapshot reader. */
export type DashboardDataSourceBlock<Q extends DataSourceQuery = DataSourceQuery> =
  DashboardDataSourceSpec<Q> & {
    kind: "dataSource";
    /**
     * Extra id namespaces this block may use (ids that predate the plugin id).
     * Without it the id MUST be prefixed by the registering plugin.
     */
    aliasNamespaces?: readonly string[];
    /**
     * Lets a dashboard wall link show this data source: the server resolves
     * the query once, AS THE LINK'S CREATOR, and serves frames to every screen.
     * Without it the panel renders as "Not available on wall screens".
     */
    snapshot?: DashboardSnapshotReader<Q>;
  };

/** A widget block: the shared spec plus, optionally, its wall-screen snapshot reader. */
export type DashboardWidgetBlock = DashboardWidgetSpec & {
  kind: "widget";
  /** See {@link DashboardDataSourceBlock.aliasNamespaces}. */
  aliasNamespaces?: readonly string[];
  /** Same as {@link DashboardDataSourceBlock.snapshot}, for a home section placed on a dashboard. */
  snapshot?: DashboardWidgetSnapshotReader;
};

/**
 * Lets plugins describe their dashboard building blocks to the backend, so AI
 * agents can discover them (`dashboards.getBuildingBlocks`) and drafted
 * dashboards are validated against them (`dashboards.propose`).
 *
 * ONE call registers a block: the shared spec (the frontend renders the same
 * spec, which lives in the owning plugin's `*-common` package) and its optional
 * `snapshot` reader. `kind` names what the block is (`"dataSource"` or
 * `"widget"`); a new block kind is a new `kind` value, never a sniffed property.
 * The block's id must be prefixed by the registering plugin (or a declared
 * `aliasNamespaces` entry). Registration is buffered, so load order does not
 * matter.
 *
 * @example
 * ```ts
 * env
 *   .getExtensionPoint(dashboardBlockExtensionPoint)
 *   .register({ kind: "dataSource", ...sloObjectivesDataSourceSpec, snapshot: sloObjectivesSnapshotReader });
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
createExtensionPoint<DashboardBlockExtensionPoint>({
    plugin: pluginMetadata,
    id: "block",
    contributions: { register: { ids: "qualified", idAt: ["dataSourceId", "widgetId"], namespacesAt: "aliasNamespaces" } },
    description: "Register a dashboard building block (a data source or widget) so AI agents can discover it and drafted dashboards are validated.",
    since: "1.0.0",
  });
