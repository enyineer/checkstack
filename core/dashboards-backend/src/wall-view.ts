import type { AuthUser } from "@checkstack/backend-api";
import {
  resolveTimeRange,
  type AccessRule,
  toRecord,
  loadErrorText,
} from "@checkstack/common";
import {
  DASHBOARD_WALL_VIEW,
  DashboardWallScopeSchema,
  applyLegend,
  DASHBOARD_WIDGET_PANEL_TYPE,
  WALL_MAX_SNAPSHOT_BYTES,
  WALL_READER_TIMEOUT_MS,
  WALL_SNAPSHOT_TTL_MS,
  type Dashboard,
  type DashboardDataSourceSpec,
  type DashboardWallPayload,
  type Panel,
  type PanelQuery,
  type WallPanelSnapshot,
  type WallQueryState,
  type WallWidgetState,
  WidgetPanelOptionsSchema,
} from "@checkstack/dashboards-common";
import { parseStoredQuery } from "./building-blocks";
import type { TriageCreatorIssueReader } from "@checkstack/triage-common";
import type {
  TriageWallCreator,
  TriageWallViewProvider,
  TriageWallViewRead,
} from "@checkstack/triage-backend-api";
import {
  RESTRICTED_MESSAGE,
  RESTRICTED_STATE,
  UNSUPPORTED_STATE,
  boundFrames,
  fitSnapshotsToBudget,
  mapWithConcurrency,
  principalFingerprint,
  quantizeNow,
  snapshotCacheKey,
  stripPanelQueries,
  withTimeout,
} from "./snapshot.logic";
import type {
  DashboardSnapshotReadArgs,
  DashboardSnapshotReader,
  DashboardWidgetSnapshotReader,
} from "@checkstack/dashboards-backend-api";

/** Panels resolved at the same time (each may fan out to its own reads). */
const PANEL_CONCURRENCY = 6;
/** Points a wall panel can usefully draw. */
const WALL_MAX_DATA_POINTS = 300;

/** Message of the tile a widget panel becomes on a wall screen. */
export const WIDGET_UNSUPPORTED_MESSAGE =
  "Not available on wall screens: this panel loads its data in the browser.";

/** The creator as a principal the access checks understand. */
export function creatorPrincipal(creator: TriageWallCreator): AuthUser {
  return {
    type: "user",
    id: creator.id,
    name: creator.name,
    roles: [...creator.roles],
    accessRules: [...creator.accessRules],
    teamIds: [...creator.teamIds],
  };
}

/** The system a query reads: its own, else the dashboard's. */
export function querySystemId({
  query,
  dashboard,
}: {
  query: Pick<PanelQuery, "systemId">;
  dashboard: Pick<Dashboard, "systemId">;
}): string | undefined {
  return query.systemId ?? dashboard.systemId ?? undefined;
}

/** A panel's queries that run (visible ones, in order). */
export function visibleQueries(panel: Panel): PanelQuery[] {
  return panel.queries.filter((q) => !q.hidden);
}

/** What the wall view needs from the rest of the plugin (injected, so it is testable). */
export interface DashboardWallViewDeps {
  /** The dashboard, or `undefined` when it does not exist (anymore). */
  getDashboard(args: { id: string }): Promise<Dashboard | undefined>;
  /**
   * May `principal` view `dashboard` right now: a team grant, the manage rule
   * or its visibility, AND its catalog system (if any) readable. The same
   * decision the dashboard's own page makes (`filterDashboardsForCaller`).
   * `false` revokes the link for good, so a lookup that failed must THROW.
   */
  canViewDashboard(args: {
    principal: AuthUser;
    dashboard: Dashboard;
  }): Promise<boolean>;
  /** Narrow catalog system ids to those `principal` may read. */
  readableSystemIds(args: {
    principal: AuthUser;
    ids: readonly string[];
  }): Promise<ReadonlySet<string>>;
  /** The data source spec (query schema) for an id, if one is registered. */
  dataSourceSpec(id: string): DashboardDataSourceSpec | undefined;
  /** The snapshot reader of a data source, if it contributes one. */
  snapshotReader(id: string): DashboardSnapshotReader | undefined;
  /** The widget snapshot reader of a `DashboardSlot` widget, if one contributes it. */
  widgetSnapshotReader(widgetId: string): DashboardWidgetSnapshotReader | undefined;
  /** Why a widget has no wall form (shown on its tile); a default applies. */
  widgetUnsupportedMessage(widgetId: string): string | undefined;
  /** Narrow ids by the creator's rule or team grants (see the reader contract). */
  gate(args: {
    principal: AuthUser;
    accessRule: AccessRule;
    resourceType?: string;
    ids: readonly string[];
  }): Promise<string[]>;
  /**
   * The shared cache: `load` runs on a miss, and only a RESOLVED value is
   * stored (a rejection is not). Keys are already creator-specific.
   */
  cache: {
    read<T>(args: {
      key: string;
      ttlMs: number;
      load: () => Promise<T>;
    }): Promise<T>;
  };
  rpcClient: DashboardSnapshotReadArgs<Record<string, unknown>>["rpcClient"];
  /** Report an unexpected reader failure (never shown to the viewer). */
  onReaderError(args: { dataSourceId: string; error: unknown }): void;
}

/** Thrown inside a cached load so a non-`ok` state is returned but never stored. */
class UncachedState extends Error {
  constructor(readonly state: { status: "restricted"; message: string }) {
    super("uncached wall query state");
  }
}

/**
 * The dashboard wall view: the `dashboard` provider of triage's wall-view
 * extension point. All authorization is HANDLER-ENFORCED and pinned by
 * `wall-view.test.ts`:
 *
 * - create: the principal must be able to view the dashboard;
 * - read: the dashboard must still exist and be viewable by the creator (else
 *   the link is revoked), every query's system must still be readable by the
 *   creator (else that query is `restricted`), and a reader narrows its own
 *   ids with the creator's grants before it reads with trusted access.
 */
export function createDashboardWallView(
  deps: DashboardWallViewDeps,
): TriageWallViewProvider {
  async function resolveQuery({
    query,
    dashboard,
    creator,
    principal,
    fingerprint,
    readableSystems,
    window,
    readIssues,
  }: {
    query: PanelQuery;
    dashboard: Dashboard;
    creator: TriageWallCreator;
    principal: AuthUser;
    fingerprint: string;
    readableSystems: ReadonlySet<string>;
    window: { from: Date; to: Date };
    readIssues: TriageCreatorIssueReader;
  }): Promise<WallQueryState> {
    const reader = deps.snapshotReader(query.dataSourceId);
    const spec = deps.dataSourceSpec(query.dataSourceId);
    if (!reader || !spec) return UNSUPPORTED_STATE;
    const systemId = querySystemId({ query, dashboard });
    if (!systemId || !readableSystems.has(systemId)) return RESTRICTED_STATE;
    const parsed = spec.query.safeValidate(
      parseStoredQuery({ spec, query: query.query }),
    );
    if (!parsed.success) {
      return { status: "error", message: "This panel's query is not valid." };
    }
    const key = snapshotCacheKey({
      creatorId: creator.id,
      fingerprint,
      dataSourceId: query.dataSourceId,
      systemId,
      query: parsed.data,
      from: window.from,
      to: window.to,
    });
    try {
      return await deps.cache.read<WallQueryState>({
        key,
        ttlMs: WALL_SNAPSHOT_TTL_MS,
        load: async () => {
          const result = await withTimeout({
            promise: reader.read({
              query: parsed.data,
              systemId,
              timeRange: window,
              maxDataPoints: WALL_MAX_DATA_POINTS,
              gate: ({ accessRule, resourceType, ids }) =>
                deps.gate({ principal, accessRule, resourceType, ids }),
              readIssues,
              rpcClient: deps.rpcClient,
            }),
            ms: WALL_READER_TIMEOUT_MS,
            message: "snapshot reader timed out",
          });
          if (result.status === "restricted") {
            throw new UncachedState({
              status: "restricted",
              message: RESTRICTED_MESSAGE,
            });
          }
          const bounded = boundFrames({ frames: result.frames });
          return {
            status: "ok",
            frames: bounded.frames,
            truncated: bounded.truncated,
            ...(result.summary ? { summary: result.summary } : {}),
          };
        },
      });
    } catch (error) {
      if (error instanceof UncachedState) return error.state;
      deps.onReaderError({ dataSourceId: query.dataSourceId, error });
      return { status: "error", message: loadErrorText({ thing: "this panel" }) };
    }
  }

  async function resolveWidget({
    panel,
    creator,
    principal,
    fingerprint,
    window,
    readIssues,
  }: {
    readIssues: TriageCreatorIssueReader;
    panel: Panel;
    creator: TriageWallCreator;
    principal: AuthUser;
    fingerprint: string;
    window: { from: Date; to: Date };
  }): Promise<WallWidgetState> {
    const { widgetId } = WidgetPanelOptionsSchema.parse(panel.options);
    const reader = deps.widgetSnapshotReader(widgetId);
    if (!reader) {
      return {
        status: "unsupported",
        message: deps.widgetUnsupportedMessage(widgetId) ?? WIDGET_UNSUPPORTED_MESSAGE,
      };
    }
    const key = snapshotCacheKey({
      creatorId: creator.id,
      fingerprint,
      dataSourceId: `widget:${widgetId}`,
      systemId: "",
      query: {},
      from: window.from,
      to: window.to,
    });
    try {
      return await deps.cache.read<WallWidgetState>({
        key,
        ttlMs: WALL_SNAPSHOT_TTL_MS,
        load: async () => {
          const result = await withTimeout({
            promise: reader.read({
              widgetId,
              timeRange: window,
              readableSystemIds: async (ids) => [
                ...(await deps.readableSystemIds({ principal, ids })),
              ],
              gate: ({ accessRule, resourceType, ids }) =>
                deps.gate({ principal, accessRule, resourceType, ids }),
              readIssues,
              rpcClient: deps.rpcClient,
            }),
            ms: WALL_READER_TIMEOUT_MS,
            message: "widget snapshot reader timed out",
          });
          if (result.status === "restricted") {
            throw new UncachedState({
              status: "restricted",
              message: RESTRICTED_MESSAGE,
            });
          }
          const bounded = boundFrames({ frames: result.frames });
          return {
            status: "ok",
            visualization: result.visualization,
            ...(result.title ? { title: result.title } : {}),
            frames: bounded.frames,
            truncated: bounded.truncated,
          };
        },
      });
    } catch (error) {
      if (error instanceof UncachedState) return error.state;
      deps.onReaderError({ dataSourceId: `widget:${widgetId}`, error });
      return { status: "error", message: loadErrorText({ thing: "this panel" }) };
    }
  }

  return {
    id: DASHBOARD_WALL_VIEW,

    async authorizeCreate({ principal, scope: rawScope, environmentId }) {
      const parsed = DashboardWallScopeSchema.safeParse(rawScope);
      if (!parsed.success) {
        return { ok: false, problems: ["A dashboard link needs a dashboard."] };
      }
      const scope = parsed.data;
      if (environmentId) {
        return {
          ok: false,
          problems: [
            "A dashboard wall link takes no environment: the dashboard's own queries pick theirs.",
          ],
        };
      }
      const dashboard = await deps.getDashboard({ id: scope.dashboardId });
      if (!dashboard || !(await deps.canViewDashboard({ principal, dashboard }))) {
        return {
          ok: false,
          problems: [
            "You cannot see this dashboard, so a link cannot show it. Pick a dashboard you can open.",
          ],
        };
      }
      return { ok: true };
    },

    async read({
      scope: rawScope,
      creator,
      now,
      readIssues,
    }): Promise<TriageWallViewRead> {
      const parsed = DashboardWallScopeSchema.safeParse(rawScope);
      if (!parsed.success) return { state: "unavailable", revoke: false };
      const scope = parsed.data;
      const dashboard = await deps.getDashboard({ id: scope.dashboardId });
      // Deleted: nothing will ever be shown again.
      if (!dashboard) return { state: "unavailable", revoke: true };
      const principal = creatorPrincipal(creator);
      if (!(await deps.canViewDashboard({ principal, dashboard }))) {
        return { state: "unavailable", revoke: true };
      }

      const at = quantizeNow({ now, windowMs: WALL_SNAPSHOT_TTL_MS });
      const window = resolveTimeRange({
        range: dashboard.settings.timeRange,
        now: at,
      });
      const fingerprint = principalFingerprint(creator);

      const systemIds = [
        ...new Set(
          dashboard.panels.flatMap((panel) =>
            visibleQueries(panel).flatMap((query) => {
              const id = querySystemId({ query, dashboard });
              return id ? [id] : [];
            }),
          ),
        ),
      ];
      const readableSystems =
        systemIds.length === 0
          ? new Set<string>()
          : await deps.readableSystemIds({ principal, ids: systemIds });

      const snapshots = await mapWithConcurrency({
        items: dashboard.panels,
        limit: PANEL_CONCURRENCY,
        fn: async (panel): Promise<WallPanelSnapshot> => {
          if (panel.type === DASHBOARD_WIDGET_PANEL_TYPE) {
            return {
              panelId: panel.id,
              widget: await resolveWidget({
                panel,
                creator,
                principal,
                fingerprint,
                window,
                readIssues,
              }),
              queries: [],
            };
          }
          const queries = await Promise.all(
            visibleQueries(panel).map(async (query) => {
              const state = await resolveQuery({
                query,
                dashboard,
                creator,
                principal,
                fingerprint,
                readableSystems,
                window,
                readIssues,
              });
              return {
                refId: query.refId,
                // The panel's series names, as the dashboard page shows them.
                // Applied here: the cache is shared by panels that differ in them.
                state:
                  state.status === "ok"
                    ? {
                        ...state,
                        frames: applyLegend({
                          frames: state.frames,
                          legend: query.legend,
                        }),
                      }
                    : state,
              };
            }),
          );
          return { panelId: panel.id, queries };
        },
      });

      const fitted = fitSnapshotsToBudget({
        snapshots,
        panels: dashboard.panels,
        maxBytes: WALL_MAX_SNAPSHOT_BYTES,
      });
      const truncated =
        fitted.truncated ||
        fitted.snapshots.some((s) =>
          s.queries.some((q) => q.state.status === "ok" && q.state.truncated),
        );
      const payload: DashboardWallPayload = {
        dashboard: {
          id: dashboard.id,
          title: dashboard.title,
          description: dashboard.description,
          panels: dashboard.panels.map((p) => stripPanelQueries(p)),
          timeRange: dashboard.settings.timeRange,
        },
        window: { from: window.from.toISOString(), to: window.to.toISOString() },
        snapshots: fitted.snapshots,
        truncated,
      };
      return {
        state: "ok",
        title: dashboard.title,
        payload: toRecord(payload),
      };
    },
  };
}
