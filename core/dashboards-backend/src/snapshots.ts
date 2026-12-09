import { createExtensionPoint, type RpcClient } from "@checkstack/backend-api";
import type { AccessRule, PluginMetadata } from "@checkstack/common";
import type { TriageCreatorIssueReader } from "@checkstack/triage-backend";
import type {
  DataFrame,
  DataSourceQuery,
  ResolvedTimeRange,
} from "@checkstack/dashboards-common";

/**
 * The server-side WIDGET SNAPSHOT contract.
 *
 * A dashboard panel normally fetches its data in the browser, through the
 * owning plugin's own RPCs, as the viewing user. An anonymous wall link has no
 * viewing user and no trusted browser, so a data source that wants to appear
 * on a wall screen contributes a **snapshot reader**: the server resolves the
 * panel's query once, AS THE LINK'S CREATOR, and serves frames (bounded,
 * cached on the shared cache) to every screen.
 *
 * Who decides what:
 * - The dashboards plugin (the platform here) owns the checks that are the
 *   same for every data source: the creator must still be able to view the
 *   dashboard, and must still be able to read the query's catalog system.
 *   Only then is a reader called.
 * - The reader owns the checks only it can make: it narrows the ids its query
 *   names (a stream, a check configuration) with {@link
 *   DashboardSnapshotReadArgs.gate}, which applies the creator's global rule
 *   or team grants. It then reads with trusted access (`rpcClient`).
 * - A data source without a reader renders as a "Not available on wall
 *   screens" tile. No data source is exposed implicitly.
 *
 * Registration is buffered, so load order does not matter. The owning plugin
 * imports dashboards-backend (it already does to register its data source
 * spec); dashboards-backend imports no data source plugin.
 */
export interface DashboardSnapshotReadArgs<Q extends DataSourceQuery> {
  /** The stored query, parsed with the data source spec's `querySchema`. */
  query: Q;
  /** The catalog system the query reads (the panel's or the dashboard's). */
  systemId: string;
  /** The dashboard's time range, resolved and rounded to the cache window. */
  timeRange: ResolvedTimeRange;
  /** Upper bound on points per series worth returning. */
  maxDataPoints: number;
  /**
   * Narrow `ids` (instances of `resourceType`, default derived from
   * `accessRule`) to those the link's CREATOR may read: all of them when the
   * creator holds `accessRule` globally, else the ones their team grants
   * allow. Always pass every id your query will touch through it, and read only
   * what it returns.
   */
  gate(args: {
    accessRule: AccessRule;
    resourceType?: string;
    ids: readonly string[];
  }): Promise<string[]>;
  /**
   * Triage's issue groups, read AS the link's creator: every source is gated by
   * the creator's own rules and team grants. A reader that needs the system's
   * issue verdict (the one status model) MUST use this and never read triage
   * through `rpcClient`, which sees every source and would let an issue the
   * creator may not read shape a status shown on an anonymous screen.
   */
  readIssues: TriageCreatorIssueReader;
  /** Trusted service client of the platform: reads are NOT filtered by it, so gate first. */
  rpcClient: RpcClient;
}

/** What a reader answers. */
export type DashboardSnapshotResult =
  | { status: "ok"; frames: DataFrame[] }
  /** The creator may not read what this query names (after gating). */
  | { status: "restricted" };

export interface DashboardSnapshotReader<
  Q extends DataSourceQuery = DataSourceQuery,
> {
  /** The qualified data source id this reader serves, e.g. `slo.objectives`. */
  dataSourceId: string;
  /**
   * Resolve the query. Return frames in the same shape the data source's
   * frontend emits (share the mapping code through your `*-common` package),
   * or `restricted`. Throw only for a real failure; it shows as an error tile.
   */
  read(args: DashboardSnapshotReadArgs<Q>): Promise<DashboardSnapshotResult>;
}

export interface DashboardSnapshotExtensionPoint {
  registerSnapshotReader<Q extends DataSourceQuery>(
    reader: DashboardSnapshotReader<Q>,
    pluginMetadata: PluginMetadata,
  ): void;
}

export const dashboardSnapshotExtensionPoint =
  createExtensionPoint<DashboardSnapshotExtensionPoint>(
    "dashboards.snapshotReaders",
  );

/** The snapshot readers registered on this instance, by data source id. */
export interface SnapshotReaderRegistry {
  register(reader: DashboardSnapshotReader): void;
  get(dataSourceId: string): DashboardSnapshotReader | undefined;
  /** The data source ids that have a reader (what a wall screen can show). */
  dataSourceIds(): string[];
}

export function createSnapshotReaderRegistry(): SnapshotReaderRegistry {
  const readers = new Map<string, DashboardSnapshotReader>();
  return {
    register(reader) {
      if (readers.has(reader.dataSourceId)) {
        throw new Error(
          `Dashboard snapshot reader for ${reader.dataSourceId} is already registered`,
        );
      }
      readers.set(reader.dataSourceId, reader);
    },
    get: (dataSourceId) => readers.get(dataSourceId),
    dataSourceIds: () => [...readers.keys()].toSorted(),
  };
}
