import { desc, eq, ilike, inArray, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  DashboardSettingsSchema,
  type CreateDashboardInput,
  type Dashboard,
  type DashboardSummary,
  type UpdateDashboardInput,
} from "@checkstack/dashboards-common";
import * as schema from "./schema";
import { dashboards, homeDashboards } from "./schema";

type Db = SafeDatabase<typeof schema>;

/** `home_dashboards.scope` of the organization-wide home dashboard. */
export const GLOBAL_HOME_SCOPE = "global";
/** `home_dashboards.scope` of one user's personal home dashboard. */
export const userHomeScope = (userId: string): string => `user:${userId}`;
type Row = typeof dashboards.$inferSelect;

/** `ids` with `fromRoleId` replaced by `toRoleId`, without duplicates (pure). */
export function replaceRoleId({
  ids,
  fromRoleId,
  toRoleId,
}: {
  ids: readonly string[];
  fromRoleId: string;
  toRoleId: string;
}): string[] {
  return [...new Set(ids.map((id) => (id === fromRoleId ? toRoleId : id)))];
}

export function mapDashboardRow(row: Row): Dashboard {
  return {
    id: row.id,
    systemId: row.systemId,
    title: row.title,
    description: row.description,
    tags: row.tags,
    panels: row.panels,
    visibility: row.visibility,
    visibleRoleIds: row.visibleRoleIds,
    // Older rows / hand-edited JSON get defaults rather than failing the read.
    settings: DashboardSettingsSchema.parse(row.settings ?? {}),
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toSummary(dashboard: Dashboard): DashboardSummary {
  return {
    id: dashboard.id,
    systemId: dashboard.systemId,
    title: dashboard.title,
    description: dashboard.description,
    tags: dashboard.tags,
    visibility: dashboard.visibility,
    visibleRoleIds: dashboard.visibleRoleIds,
    panelCount: dashboard.panels.length,
    createdBy: dashboard.createdBy,
    createdAt: dashboard.createdAt,
    updatedAt: dashboard.updatedAt,
  };
}

export class DashboardService {
  /**
   * @param onLinksChanged called after every COMMITTED change to a dashboard's
   *   system link (create, delete, a deleted system's dashboards removed) so the
   *   team-access inheritance edge drops what it derived from the links. A
   *   failure is swallowed (the derivative still expires on its TTL).
   */
  constructor(
    private readonly db: Db,
    private readonly options: { onLinksChanged?: () => Promise<void> } = {},
  ) {}

  private async announceLinksChanged(): Promise<void> {
    try {
      await this.options.onLinksChanged?.();
    } catch {
      // Never fail a committed write over a cache-invalidation hiccup.
    }
  }

  /**
   * The system each dashboard belongs to (one set-based query): the `parentsOf`
   * half of the team-access inheritance edge. A global dashboard (no system) is
   * absent from the map and gets direct grants only.
   */
  async listSystemIdsByDashboard(
    dashboardIds: string[],
  ): Promise<Map<string, string[]>> {
    const byDashboard = new Map<string, string[]>();
    if (dashboardIds.length === 0) return byDashboard;
    const rows = await this.db
      .select({ id: dashboards.id, systemId: dashboards.systemId })
      .from(dashboards)
      .where(inArray(dashboards.id, [...new Set(dashboardIds)]));
    for (const row of rows) {
      if (row.systemId !== null) byDashboard.set(row.id, [row.systemId]);
    }
    return byDashboard;
  }

  /**
   * The dashboards of each system (one set-based query): the `childrenOf` half
   * of the inheritance edge. Systems without a dashboard are absent.
   */
  async listDashboardIdsBySystems(
    systemIds: string[],
  ): Promise<Map<string, string[]>> {
    const bySystem = new Map<string, string[]>();
    if (systemIds.length === 0) return bySystem;
    const rows = await this.db
      .select({ id: dashboards.id, systemId: dashboards.systemId })
      .from(dashboards)
      .where(inArray(dashboards.systemId, [...new Set(systemIds)]));
    for (const row of rows) {
      if (row.systemId === null) continue;
      const list = bySystem.get(row.systemId);
      if (list) list.push(row.id);
      else bySystem.set(row.systemId, [row.id]);
    }
    return bySystem;
  }

  async list(): Promise<Dashboard[]> {
    const rows = await this.db
      .select()
      .from(dashboards)
      .orderBy(desc(dashboards.updatedAt));
    return rows.map((r) => mapDashboardRow(r));
  }

  async listForSystem({ systemId }: { systemId: string }): Promise<Dashboard[]> {
    const rows = await this.db
      .select()
      .from(dashboards)
      .where(eq(dashboards.systemId, systemId))
      .orderBy(dashboards.title);
    return rows.map((r) => mapDashboardRow(r));
  }

  async get({ id }: { id: string }): Promise<Dashboard | undefined> {
    const [row] = await this.db
      .select()
      .from(dashboards)
      .where(eq(dashboards.id, id));
    return row ? mapDashboardRow(row) : undefined;
  }

  async create({
    input,
    createdBy,
  }: {
    input: CreateDashboardInput;
    createdBy: string | null;
  }): Promise<Dashboard> {
    const [row] = await this.db
      .insert(dashboards)
      .values({
        id: crypto.randomUUID(),
        systemId: input.systemId ?? null,
        title: input.title,
        description: input.description ?? null,
        tags: input.tags,
        panels: input.panels,
        settings: input.settings,
        visibility: input.visibility,
        visibleRoleIds: input.visibleRoleIds,
        createdBy,
      })
      .returning();
    await this.announceLinksChanged();
    return mapDashboardRow(row);
  }

  async update({
    input,
  }: {
    input: UpdateDashboardInput;
  }): Promise<Dashboard | undefined> {
    const { id, ...patch } = input;
    const [row] = await this.db
      .update(dashboards)
      .set({
        ...(patch.title === undefined ? {} : { title: patch.title }),
        ...(patch.description === undefined
          ? {}
          : { description: patch.description }),
        ...(patch.tags === undefined ? {} : { tags: patch.tags }),
        ...(patch.panels === undefined ? {} : { panels: patch.panels }),
        ...(patch.settings === undefined ? {} : { settings: patch.settings }),
        ...(patch.visibility === undefined ? {} : { visibility: patch.visibility }),
        ...(patch.visibleRoleIds === undefined
          ? {}
          : { visibleRoleIds: patch.visibleRoleIds }),
        updatedAt: new Date(),
      })
      .where(eq(dashboards.id, id))
      .returning();
    return row ? mapDashboardRow(row) : undefined;
  }

  async delete({ id }: { id: string }): Promise<boolean> {
    const rows = await this.db
      .delete(dashboards)
      .where(eq(dashboards.id, id))
      .returning({ id: dashboards.id });
    if (rows.length > 0) await this.announceLinksChanged();
    return rows.length > 0;
  }

  /**
   * Point dashboards that list a replaced role (the old "users" role became
   * Viewer) at its replacement. Idempotent. Returns the number rewritten.
   */
  async replaceVisibleRole({
    fromRoleId,
    toRoleId,
  }: {
    fromRoleId: string;
    toRoleId: string;
  }): Promise<number> {
    const rows = await this.db
      .select({ id: dashboards.id, visibleRoleIds: dashboards.visibleRoleIds })
      .from(dashboards)
      .where(
        sql`${dashboards.visibleRoleIds} @> ${JSON.stringify([fromRoleId])}::jsonb`,
      );
    for (const row of rows) {
      await this.db
        .update(dashboards)
        .set({
          visibleRoleIds: replaceRoleId({
            ids: row.visibleRoleIds,
            fromRoleId,
            toRoleId,
          }),
        })
        .where(eq(dashboards.id, row.id));
    }
    return rows.length;
  }

  /** Remove every dashboard of a deleted system. Returns the removed count. */
  async deleteForSystem({ systemId }: { systemId: string }): Promise<number> {
    const rows = await this.db
      .delete(dashboards)
      .where(eq(dashboards.systemId, systemId))
      .returning({ id: dashboards.id });
    if (rows.length > 0) await this.announceLinksChanged();
    return rows.length;
  }

  /** The stored home choices (unvalidated) for a user and the organization. */
  async getHomeChoices({
    userId,
  }: {
    userId: string | null;
  }): Promise<{ userChoiceId: string | null; globalChoiceId: string | null }> {
    const scopes = [GLOBAL_HOME_SCOPE, ...(userId ? [userHomeScope(userId)] : [])];
    const rows = await this.db
      .select({ scope: homeDashboards.scope, dashboardId: homeDashboards.dashboardId })
      .from(homeDashboards)
      .where(inArray(homeDashboards.scope, scopes));
    const byScope = new Map(rows.map((r) => [r.scope, r.dashboardId]));
    return {
      userChoiceId: userId ? (byScope.get(userHomeScope(userId)) ?? null) : null,
      globalChoiceId: byScope.get(GLOBAL_HOME_SCOPE) ?? null,
    };
  }

  /** Point a home scope at a dashboard (null clears it). False if no such dashboard. */
  async setHomeChoice({
    scope,
    dashboardId,
  }: {
    scope: string;
    dashboardId: string | null;
  }): Promise<boolean> {
    if (dashboardId === null) {
      await this.db.delete(homeDashboards).where(eq(homeDashboards.scope, scope));
      return true;
    }
    if (!(await this.get({ id: dashboardId }))) return false;
    await this.db
      .insert(homeDashboards)
      .values({ scope, dashboardId })
      .onConflictDoUpdate({
        target: homeDashboards.scope,
        set: { dashboardId, updatedAt: new Date() },
      });
    return true;
  }

  async getMany({ ids }: { ids: string[] }): Promise<Dashboard[]> {
    if (ids.length === 0) return [];
    const rows = await this.db
      .select()
      .from(dashboards)
      .where(inArray(dashboards.id, ids));
    return rows.map((r) => mapDashboardRow(r));
  }

  async resolveNames({ ids }: { ids: string[] }): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await this.db
      .select({ id: dashboards.id, title: dashboards.title })
      .from(dashboards)
      .where(inArray(dashboards.id, ids));
    return new Map(rows.map((r) => [r.id, r.title]));
  }

  async search({
    query,
    limit,
  }: {
    query: string;
    limit: number;
  }): Promise<Array<{ id: string; name: string }>> {
    const escaped = query.replaceAll(/[\\%_]/g, (c) => `\\${c}`);
    return this.db
      .select({ id: dashboards.id, name: dashboards.title })
      .from(dashboards)
      .where(ilike(dashboards.title, `%${escaped}%`))
      .orderBy(dashboards.title)
      .limit(limit);
  }
}
