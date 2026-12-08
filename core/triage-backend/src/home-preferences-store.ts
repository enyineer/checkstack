import { eq } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  resolveStoredHomePreferences,
  type GetHomePreferencesOutput,
  type SetHomePreferencesInput,
} from "@checkstack/triage-common";
import * as schema from "./schema";

/**
 * Per-user Home preferences (view and scope). One Postgres row per user, so
 * every pod answers the same; a user only ever touches their own row because
 * every method is keyed on the caller's id.
 */
export interface HomePreferencesStore {
  get(args: { userId: string }): Promise<GetHomePreferencesOutput>;
  /** Upsert only the given fields; a field left out keeps its value. */
  update(args: {
    userId: string;
    changes: SetHomePreferencesInput;
    now?: Date;
  }): Promise<GetHomePreferencesOutput>;
  deleteForUser(args: { userId: string }): Promise<void>;
}

/**
 * The column changes of a partial update: only the fields the caller passed,
 * plus the touched timestamp.
 */
export function buildHomePreferencesChanges({
  changes,
  now,
}: {
  changes: SetHomePreferencesInput;
  now: Date;
}): { view?: string; scope?: string; updatedAt: Date } {
  const columns: { view?: string; scope?: string; updatedAt: Date } = {
    updatedAt: now,
  };
  if (changes.view !== undefined) columns.view = changes.view;
  if (changes.scope !== undefined) columns.scope = changes.scope;
  return columns;
}

export function createHomePreferencesStore({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): HomePreferencesStore {
  const table = schema.triageHomePreferences;
  return {
    async get({ userId }) {
      const rows = await db
        .select({ view: table.view, scope: table.scope })
        .from(table)
        .where(eq(table.userId, userId))
        .limit(1);
      return resolveStoredHomePreferences({
        view: rows[0]?.view,
        scope: rows[0]?.scope,
      });
    },

    async update({ userId, changes, now = new Date() }) {
      const columns = buildHomePreferencesChanges({ changes, now });
      const rows = await db
        .insert(table)
        .values([{ userId, ...columns }])
        .onConflictDoUpdate({ target: [table.userId], set: columns })
        .returning({ view: table.view, scope: table.scope });
      return resolveStoredHomePreferences({
        view: rows[0]?.view,
        scope: rows[0]?.scope,
      });
    },

    async deleteForUser({ userId }) {
      await db.delete(table).where(eq(table.userId, userId));
    },
  };
}
