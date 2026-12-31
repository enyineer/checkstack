import { mergePartialUpdate } from "@checkstack/common";
import { containsPattern } from "@checkstack/backend-api";
import { asc, desc, eq, ilike, inArray, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  DashboardSettingsSchema,
  type CreateDashboardInput,
  type Dashboard,
  type DashboardSummary,
  type UpdateDashboardInput,
  type DashboardSettings,
} from "@checkstack/dashboards-common";
import * as schema from "./schema";
import { dashboards, homeDashboardPins, homePinLists } from "./schema";

type Db = SafeDatabase<typeof schema>;

/** `home_dashboard_pins.scope` of the organization-wide default pins. */
export const GLOBAL_HOME_SCOPE = "global";
/** `home_dashboard_pins.scope` of one user's own pins. */
export const userHomeScope = (userId: string): string => `user:${userId}`;

/** The stored (unvalidated) pins a caller's Home is resolved from. */
export interface StoredHomePins {
  /** The user's own ordered list; null when they never made one. */
  userList: string[] | null;
  /** The organization-wide default pins, ordered. */
  globalIds: string[];
}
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

  /**
   * Run `run` in ONE database transaction with a twin of this service bound to
   * it, so a caller can perform the write AND record an outbox hook
   * (`emitResourceLifecycle({ tx })`) atomically: the event commits or rolls
   * back with the write. The twin's "links changed" announcement is held back
   * and sent only AFTER the transaction commits (a rollback sends none).
   */
  async inTransaction<T>({
    run,
  }: {
    run: (args: {
      tx: Parameters<Parameters<Db["transaction"]>[0]>[0];
      store: DashboardService;
    }) => Promise<T>;
  }): Promise<T> {
    let linksChanged = false;
    const result = await this.db.transaction(async (tx) =>
      run({
        tx,
        store: new DashboardService(tx as unknown as Db, {
          onLinksChanged: async () => {
            linksChanged = true;
          },
        }),
      }),
    );
    if (linksChanged) await this.announceLinksChanged();
    return result;
  }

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
    let settings: DashboardSettings | undefined;
    if (patch.settings !== undefined) {
      const current = await this.get({ id });
      if (!current) return undefined;
      settings = mergePartialUpdate({
        schema: DashboardSettingsSchema,
        current: current.settings,
        update: patch.settings,
      });
    }
    const [row] = await this.db
      .update(dashboards)
      .set({
        ...(patch.title === undefined ? {} : { title: patch.title }),
        ...(patch.description === undefined
          ? {}
          : { description: patch.description }),
        ...(patch.tags === undefined ? {} : { tags: patch.tags }),
        ...(patch.panels === undefined ? {} : { panels: patch.panels }),
        ...(settings === undefined ? {} : { settings }),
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
   * Viewer) at its replacement. Idempotent. Returns the ids rewritten.
   */
  async replaceVisibleRole({
    fromRoleId,
    toRoleId,
  }: {
    fromRoleId: string;
    toRoleId: string;
  }): Promise<string[]> {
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
    return rows.map((row) => row.id);
  }

  /** Remove every dashboard of a deleted system. Returns the removed ids. */
  async deleteForSystem({ systemId }: { systemId: string }): Promise<string[]> {
    const rows = await this.db
      .delete(dashboards)
      .where(eq(dashboards.systemId, systemId))
      .returning({ id: dashboards.id });
    if (rows.length > 0) await this.announceLinksChanged();
    return rows.map((row) => row.id);
  }

  /**
   * The stored pins for a user and the organization (two set-based queries):
   * the user's own ordered list (null when they never made one, even an empty
   * one counts as made) and the organization's default list.
   */
  async getHomePins({ userId }: { userId: string | null }): Promise<StoredHomePins> {
    const userScope = userId ? userHomeScope(userId) : null;
    const scopes = [GLOBAL_HOME_SCOPE, ...(userScope ? [userScope] : [])];
    const [pins, lists] = await Promise.all([
      this.db
        .select({ scope: homeDashboardPins.scope, dashboardId: homeDashboardPins.dashboardId })
        .from(homeDashboardPins)
        .where(inArray(homeDashboardPins.scope, scopes))
        .orderBy(asc(homeDashboardPins.position), asc(homeDashboardPins.dashboardId)),
      userScope
        ? this.db
            .select({ scope: homePinLists.scope })
            .from(homePinLists)
            .where(eq(homePinLists.scope, userScope))
        : Promise.resolve([]),
    ]);
    const idsOf = (scope: string) =>
      pins.filter((p) => p.scope === scope).map((p) => p.dashboardId);
    return {
      userList: userScope && lists.length > 0 ? idsOf(userScope) : null,
      globalIds: idsOf(GLOBAL_HOME_SCOPE),
    };
  }

  /**
   * Replace a scope's pins with `dashboardIds`, in that order. A user scope is
   * marked as having its own list (an empty list included), so it no longer
   * follows the organization default. Returns the ids that do not exist
   * (nothing is written then).
   */
  async setHomePins({
    scope,
    dashboardIds,
  }: {
    scope: string;
    dashboardIds: string[];
  }): Promise<{ missingIds: string[] }> {
    const ids = [...new Set(dashboardIds)];
    const found = await this.getMany({ ids });
    const existing = new Set(found.map((d) => d.id));
    const missingIds = ids.filter((id) => !existing.has(id));
    if (missingIds.length > 0) return { missingIds };
    const now = new Date();
    await this.db.transaction(async (tx) => {
      await tx.delete(homeDashboardPins).where(eq(homeDashboardPins.scope, scope));
      if (ids.length > 0) {
        await tx.insert(homeDashboardPins).values(
          ids.map((dashboardId, position) => ({ scope, dashboardId, position, updatedAt: now })),
        );
      }
      if (scope !== GLOBAL_HOME_SCOPE) {
        await tx
          .insert(homePinLists)
          .values({ scope, updatedAt: now })
          .onConflictDoUpdate({ target: homePinLists.scope, set: { updatedAt: now } });
      }
    });
    return { missingIds: [] };
  }

  /** Drop a scope's own pins and list marker (a user goes back to the default). */
  async resetHomePins({ scope }: { scope: string }): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.delete(homeDashboardPins).where(eq(homeDashboardPins.scope, scope));
      await tx.delete(homePinLists).where(eq(homePinLists.scope, scope));
    });
  }

  /** Remove a deleted user's pins (their scope only). */
  async deleteHomePinsForUser({ userId }: { userId: string }): Promise<void> {
    await this.resetHomePins({ scope: userHomeScope(userId) });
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
    return this.db
      .select({ id: dashboards.id, name: dashboards.title })
      .from(dashboards)
      .where(ilike(dashboards.title, containsPattern(query)))
      .orderBy(dashboards.title)
      .limit(limit);
  }
}
