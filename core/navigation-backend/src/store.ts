import { and, eq, inArray } from "drizzle-orm";
import {
  withScopedTransaction,
  type SafeDatabase,
} from "@checkstack/backend-api";
import type {
  NavItemKind,
  NavPreferences,
  NavTarget,
} from "@checkstack/navigation-common";
import * as schema from "./schema";
import { planReorder, planStar, selectRecentToPrune } from "./plan";

/** A stored nav item row; `target` is unvalidated JSON until parsed. */
export interface NavItemRow {
  key: string;
  kind: string;
  target: unknown;
  label: string;
  position: number;
  visitedAt: Date;
  createdAt: Date;
}

export type StarResult =
  | { ok: true; row: NavItemRow }
  | { ok: false; reason: "limit" };

/**
 * Persistence for the navigation plugin. EVERY method takes the user id
 * explicitly and touches only that user's rows; the router always passes the
 * session user's id, never one from the request input.
 */
export interface NavigationStore {
  listItems(props: { userId: string; kind: NavItemKind }): Promise<NavItemRow[]>;
  star(props: {
    userId: string;
    key: string;
    target: NavTarget;
    label: string;
    limit: number;
  }): Promise<StarResult>;
  unstar(props: { userId: string; key: string }): Promise<void>;
  reorderStarred(props: { userId: string; keys: string[] }): Promise<void>;
  recordVisit(props: {
    userId: string;
    key: string;
    target: NavTarget;
    label: string;
    limit: number;
  }): Promise<void>;
  getPreferences(props: { userId: string }): Promise<NavPreferences | undefined>;
  setPreferences(props: {
    userId: string;
    update: Partial<NavPreferences>;
  }): Promise<NavPreferences>;
  deleteUser(props: { userId: string }): Promise<void>;
  /** Clear every user's default environment that names one of these ids. */
  forgetEnvironments(props: { ids: readonly string[] }): Promise<void>;
}

const ownRows = ({ userId, kind }: { userId: string; kind: NavItemKind }) =>
  and(eq(schema.userNavItem.userId, userId), eq(schema.userNavItem.kind, kind));

/** The Postgres-backed store: all state lives in the plugin's own tables. */
export function createDbNavigationStore({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): NavigationStore {
  return {
    async listItems({ userId, kind }) {
      return db
        .select()
        .from(schema.userNavItem)
        .where(ownRows({ userId, kind }));
    },

    async star({ userId, key, target, label, limit }) {
      return withScopedTransaction({
        db,
        run: async (tx): Promise<StarResult> => {
          const existing = await tx
            .select({
              key: schema.userNavItem.key,
              position: schema.userNavItem.position,
            })
            .from(schema.userNavItem)
            .where(ownRows({ userId, kind: "star" }));
          const plan = planStar({ existing, key, limit });
          if (plan.action === "reject") return { ok: false, reason: "limit" };
          const position = plan.action === "insert" ? plan.position : 0;
          // Upsert so a concurrent star of the same key stays idempotent: the
          // conflict path refreshes label/target and never moves the item.
          const rows = await tx
            .insert(schema.userNavItem)
            .values({ userId, kind: "star", key, target, label, position })
            .onConflictDoUpdate({
              target: [
                schema.userNavItem.userId,
                schema.userNavItem.kind,
                schema.userNavItem.key,
              ],
              set: { target, label },
            })
            .returning();
          return { ok: true, row: rows[0] };
        },
      });
    },

    async unstar({ userId, key }) {
      await db
        .delete(schema.userNavItem)
        .where(
          and(
            ownRows({ userId, kind: "star" }),
            eq(schema.userNavItem.key, key),
          ),
        );
    },

    async reorderStarred({ userId, keys }) {
      await withScopedTransaction({
        db,
        run: async (tx) => {
          const owned = await tx
            .select({
              key: schema.userNavItem.key,
              position: schema.userNavItem.position,
            })
            .from(schema.userNavItem)
            .where(ownRows({ userId, kind: "star" }));
          for (const change of planReorder({ owned, keys })) {
            await tx
              .update(schema.userNavItem)
              .set({ position: change.position })
              .where(
                and(
                  ownRows({ userId, kind: "star" }),
                  eq(schema.userNavItem.key, change.key),
                ),
              );
          }
        },
      });
    },

    async recordVisit({ userId, key, target, label, limit }) {
      await withScopedTransaction({
        db,
        run: async (tx) => {
          const now = new Date();
          await tx
            .insert(schema.userNavItem)
            .values({
              userId,
              kind: "recent",
              key,
              target,
              label,
              visitedAt: now,
            })
            .onConflictDoUpdate({
              target: [
                schema.userNavItem.userId,
                schema.userNavItem.kind,
                schema.userNavItem.key,
              ],
              set: { target, label, visitedAt: now },
            });
          const rows = await tx
            .select({
              key: schema.userNavItem.key,
              visitedAt: schema.userNavItem.visitedAt,
            })
            .from(schema.userNavItem)
            .where(ownRows({ userId, kind: "recent" }));
          const prune = selectRecentToPrune({ rows, limit });
          if (prune.length > 0) {
            await tx
              .delete(schema.userNavItem)
              .where(
                and(
                  ownRows({ userId, kind: "recent" }),
                  inArray(schema.userNavItem.key, prune),
                ),
              );
          }
        },
      });
    },

    async getPreferences({ userId }) {
      const rows = await db
        .select({
          defaultEnvironmentId: schema.userNavPreference.defaultEnvironmentId,
        })
        .from(schema.userNavPreference)
        .where(eq(schema.userNavPreference.userId, userId))
        .limit(1);
      return rows[0];
    },

    async setPreferences({ userId, update }) {
      const changes: { defaultEnvironmentId?: string | null; updatedAt: Date } =
        { updatedAt: new Date() };
      if (update.defaultEnvironmentId !== undefined) {
        changes.defaultEnvironmentId = update.defaultEnvironmentId;
      }
      const rows = await db
        .insert(schema.userNavPreference)
        .values({ userId, ...changes })
        .onConflictDoUpdate({
          target: [schema.userNavPreference.userId],
          set: changes,
        })
        .returning({
          defaultEnvironmentId: schema.userNavPreference.defaultEnvironmentId,
        });
      return { defaultEnvironmentId: rows[0]?.defaultEnvironmentId ?? null };
    },

    async deleteUser({ userId }) {
      await withScopedTransaction({
        db,
        run: async (tx) => {
          await tx
            .delete(schema.userNavItem)
            .where(eq(schema.userNavItem.userId, userId));
          await tx
            .delete(schema.userNavPreference)
            .where(eq(schema.userNavPreference.userId, userId));
        },
      });
    },

    async forgetEnvironments({ ids }) {
      if (ids.length === 0) return;
      await db
        .update(schema.userNavPreference)
        .set({ defaultEnvironmentId: null, updatedAt: new Date() })
        .where(inArray(schema.userNavPreference.defaultEnvironmentId, [...ids]));
    },
  };
}
