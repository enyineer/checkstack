import { and, eq, inArray, ne } from "drizzle-orm";

import type { SafeDatabase } from "@checkstack/backend-api";

import * as schema from "./schema";

/**
 * Persistence of the team sync's provenance (plan v2, decision 3): which teams
 * the Backstage import created and manages, and which members it added itself.
 * The sync removes a member ONLY when it is recorded here, so a member a person
 * added by hand is never removed. Lives in the shared database, so every pod
 * agrees.
 */

/** A team the Backstage import manages. */
export interface ManagedTeam {
  teamId: string;
  providerId: string;
  groupRef: string;
  teamName: string;
}

export interface BackstageTeamSyncStore {
  listManaged(providerId: string): Promise<ManagedTeam[]>;
  /** The members the import added, keyed by team id. */
  listAddedMembers(teamIds: readonly string[]): Promise<Map<string, string[]>>;
  markManaged(args: ManagedTeam): Promise<void>;
  recordAddedMember(args: { teamId: string; userId: string }): Promise<void>;
  removeAddedMember(args: { teamId: string; userId: string }): Promise<void>;
  unmarkManaged(teamId: string): Promise<void>;
}

export function createBackstageTeamSyncStore({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): BackstageTeamSyncStore {
  const teams = schema.backstageManagedTeams;
  const members = schema.backstageTeamMembers;

  return {
    async listManaged(providerId) {
      const rows = await db.select().from(teams).where(eq(teams.providerId, providerId));
      return rows.map((row) => ({
        teamId: row.teamId,
        providerId: row.providerId,
        groupRef: row.groupRef,
        teamName: row.teamName,
      }));
    },

    async listAddedMembers(teamIds) {
      const map = new Map<string, string[]>();
      if (teamIds.length === 0) return map;
      const rows = await db.select().from(members).where(inArray(members.teamId, [...teamIds]));
      for (const row of rows) {
        const list = map.get(row.teamId) ?? [];
        list.push(row.userId);
        map.set(row.teamId, list);
      }
      return map;
    },

    async markManaged({ teamId, providerId, groupRef, teamName }) {
      // A group is bound to ONE team (unique on provider + group ref): a group
      // re-mapped to another team drops its old binding first.
      await db
        .delete(teams)
        .where(
          and(
            eq(teams.providerId, providerId),
            eq(teams.groupRef, groupRef),
            ne(teams.teamId, teamId),
          ),
        );
      await db
        .insert(teams)
        .values({ teamId, providerId, groupRef, teamName })
        .onConflictDoUpdate({
          target: teams.teamId,
          set: { providerId, groupRef, teamName, managedAt: new Date() },
        });
    },

    async recordAddedMember({ teamId, userId }) {
      await db.insert(members).values({ teamId, userId }).onConflictDoNothing();
    },

    async removeAddedMember({ teamId, userId }) {
      await db
        .delete(members)
        .where(and(eq(members.teamId, teamId), eq(members.userId, userId)));
    },

    async unmarkManaged(teamId) {
      await db.delete(teams).where(eq(teams.teamId, teamId));
    },
  };
}
