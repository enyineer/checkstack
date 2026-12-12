import { eq } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  resolveStoredHomePreferences,
  type GetHomePreferencesOutput,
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
  deleteForUser(args: { userId: string }): Promise<void>;
}

/** The column values of an update, plus the touched timestamp. */
export function buildHomePreferencesChanges({
  changes,
  now,
}: {
  changes: SetHomePreferencesInput;
  now: Date;
}): { scope: string; updatedAt: Date } {
  return { scope: changes.scope, updatedAt: now };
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
        .select({ scope: table.scope })
        .from(table)
        .where(eq(table.userId, userId))
        .limit(1);
      return resolveStoredHomePreferences({ scope: rows[0]?.scope });
    },

    async update({ userId, changes, now = new Date() }) {
      const columns = buildHomePreferencesChanges({ changes, now });
      const rows = await db
        .insert(table)
        .values([{ userId, ...columns }])
        .onConflictDoUpdate({ target: [table.userId], set: columns })
        .returning({ scope: table.scope });
      return resolveStoredHomePreferences({ scope: rows[0]?.scope });
    },

    async deleteForUser({ userId }) {
      await db.delete(table).where(eq(table.userId, userId));
    },
  };
}
