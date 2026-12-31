import { eq } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  planHomeVisit,
  resolveStoredHomePreferences,
  type GetHomePreferencesOutput,
  type RecordHomeVisitOutput,
  type SetHomePreferencesInput,
} from "@checkstack/triage-common";
import * as schema from "./schema";

/**
 * Per-user Home preferences (the triage scope). One Postgres row per user, so
 * every pod answers the same; a user only ever touches their own row because
 * every method is keyed on the caller's id.
 */
export interface HomePreferencesStore {
  get(args: { userId: string }): Promise<GetHomePreferencesOutput>;
  /** Upsert the user's preferences. */
  update(args: {
    userId: string;
    changes: SetHomePreferencesInput;
    now?: Date;
  }): Promise<GetHomePreferencesOutput>;
  /**
   * Stamp "Home was opened now" and return the visit before it (see
   * `planHomeVisit`: a visit within a minute of the stored one is the same).
   */
  recordVisit(args: { userId: string; now?: Date }): Promise<RecordHomeVisitOutput>;
  deleteForUser(args: { userId: string }): Promise<void>;
}

/**
 * The column values of an update: only what the caller gave (a field left out
 * keeps its stored value), plus the touched timestamp.
 */
export function buildHomePreferencesChanges({
  changes,
  now,
}: {
  changes: SetHomePreferencesInput;
  now: Date;
}): { scope?: string; hiddenSections?: string[]; updatedAt: Date } {
  return {
    ...(changes.scope === undefined ? {} : { scope: changes.scope }),
    ...(changes.hiddenSections === undefined
      ? {}
      : { hiddenSections: [...new Set(changes.hiddenSections)] }),
    updatedAt: now,
  };
}

const columns = (table: typeof schema.triageHomePreferences) => ({
  scope: table.scope,
  hiddenSections: table.hiddenSections,
  lastVisitAt: table.lastVisitAt,
});

export function createHomePreferencesStore({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): HomePreferencesStore {
  const table = schema.triageHomePreferences;
  return {
    async get({ userId }) {
      const rows = await db
        .select(columns(table))
        .from(table)
        .where(eq(table.userId, userId))
        .limit(1);
      return resolveStoredHomePreferences({ ...rows[0] });
    },

    async update({ userId, changes, now = new Date() }) {
      const changed = buildHomePreferencesChanges({ changes, now });
      const rows = await db
        .insert(table)
        .values([{ userId, ...changed }])
        .onConflictDoUpdate({ target: [table.userId], set: changed })
        .returning(columns(table));
      return resolveStoredHomePreferences({ ...rows[0] });
    },

    async recordVisit({ userId, now = new Date() }) {
      const rows = await db
        .select({ lastVisitAt: table.lastVisitAt })
        .from(table)
        .where(eq(table.userId, userId))
        .limit(1);
      const stored = rows[0]?.lastVisitAt?.toISOString() ?? null;
      const { previousVisitAt, nextVisitAt } = planHomeVisit({ stored, now });
      if (nextVisitAt !== null) {
        const stamp = new Date(nextVisitAt);
        await db
          .insert(table)
          .values([{ userId, lastVisitAt: stamp, updatedAt: stamp }])
          .onConflictDoUpdate({
            target: [table.userId],
            set: { lastVisitAt: stamp },
          });
      }
      return { previousVisitAt };
    },

    async deleteForUser({ userId }) {
      await db.delete(table).where(eq(table.userId, userId));
    },
  };
}
