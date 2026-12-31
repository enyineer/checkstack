import { and, eq, inArray } from "drizzle-orm";

import type { SafeDatabase } from "@checkstack/backend-api";

import * as schema from "./schema";
import type { BackstageLinkRow } from "./service";

/** The persistence of the Backstage component-to-system links + ignore list. */
export interface BackstageLinkStore {
  /** Insert or refresh a reported annotation link (never un-ignores it). */
  upsert(args: {
    entityRef: string;
    systemId: string;
    location: string;
    /** The import provider whose catalog declares it. */
    providerId?: string;
  }): Promise<void>;
  /**
   * Drop the annotation links a provider's catalog no longer declares: every one
   * it reported that is not in `declared`. A rejected link stays, so the
   * rejection holds when the annotation comes back.
   */
  removeUndeclared(args: {
    providerId: string;
    declared: ReadonlyArray<{ entityRef: string; systemId: string }>;
  }): Promise<number>;
  /** The systems among `systemIds` that got their owning team from the import. */
  listAssignedSystems(systemIds: readonly string[]): Promise<string[]>;
  recordAssignedSystem(args: { systemId: string; teamId: string }): Promise<void>;
  /**
   * Insert or refresh an IMPORT-created link (provenance `imported`). A row
   * that already exists (an annotation claim, or an earlier import) only has
   * its location + time refreshed; its provenance and ignore state are kept.
   */
  upsertImported(args: {
    entityRef: string;
    systemId: string;
    location: string;
  }): Promise<void>;
  listForEntities(entityRefs: readonly string[]): Promise<BackstageLinkRow[]>;
  listAll(): Promise<BackstageLinkRow[]>;
  get(args: {
    entityRef: string;
    systemId: string;
  }): Promise<BackstageLinkRow | undefined>;
  setIgnored(args: {
    entityRef: string;
    systemId: string;
    ignoredBy: string;
    reason?: string;
  }): Promise<void>;
  clearIgnored(args: { entityRef: string; systemId: string }): Promise<void>;
  /** Drop every link (ignored or not) of a deleted catalog system, and what else is stored for it. */
  removeForSystem(systemId: string): Promise<number>;
}

function toRow(row: typeof schema.backstageEntityLinks.$inferSelect): BackstageLinkRow {
  return {
    entityRef: row.entityRef,
    systemId: row.systemId,
    location: row.location,
    provenance: row.provenance,
    ignored: row.ignored,
    ignoredBy: row.ignoredBy,
    ignoredAt: row.ignoredAt,
    reason: row.reason,
    reportedAt: row.reportedAt,
  };
}

/** One link as a comparable key. */
function keyOf({ entityRef, systemId }: { entityRef: string; systemId: string }): string {
  return JSON.stringify([entityRef, systemId]);
}

export function createBackstageLinkStore({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): BackstageLinkStore {
  return {
    async upsert({ entityRef, systemId, location, providerId }) {
      await db
        .insert(schema.backstageEntityLinks)
        .values({ entityRef, systemId, location, provenance: "annotation", providerId })
        .onConflictDoUpdate({
          target: [schema.backstageEntityLinks.entityRef, schema.backstageEntityLinks.systemId],
          // Refresh the location + time; an annotation claim wins over an
          // imported row. Never touch `ignored`, so a report cannot resurrect a
          // rejected claim.
          set: {
            location,
            reportedAt: new Date(),
            provenance: "annotation",
            ...(providerId === undefined ? {} : { providerId }),
          },
        });
    },
    async removeUndeclared({ providerId, declared }) {
      const links = schema.backstageEntityLinks;
      const mine = and(
        eq(links.providerId, providerId),
        eq(links.provenance, "annotation"),
        eq(links.ignored, false),
      );
      const kept = new Set(declared.map((link) => keyOf(link)));
      const stored = await db
        .select({ entityRef: links.entityRef, systemId: links.systemId })
        .from(links)
        .where(mine);
      const gone = stored.filter((link) => !kept.has(keyOf(link)));
      for (const { entityRef, systemId } of gone) {
        await db
          .delete(links)
          .where(and(mine, eq(links.entityRef, entityRef), eq(links.systemId, systemId)));
      }
      return gone.length;
    },
    async listAssignedSystems(systemIds) {
      if (systemIds.length === 0) return [];
      const rows = await db
        .select({ systemId: schema.backstageSystemOwners.systemId })
        .from(schema.backstageSystemOwners)
        .where(inArray(schema.backstageSystemOwners.systemId, [...systemIds]));
      return rows.map((row) => row.systemId);
    },
    async recordAssignedSystem({ systemId, teamId }) {
      await db
        .insert(schema.backstageSystemOwners)
        .values({ systemId, teamId })
        .onConflictDoNothing();
    },
    async upsertImported({ entityRef, systemId, location }) {
      await db
        .insert(schema.backstageEntityLinks)
        .values({ entityRef, systemId, location, provenance: "imported" })
        .onConflictDoUpdate({
          target: [schema.backstageEntityLinks.entityRef, schema.backstageEntityLinks.systemId],
          // Refresh the location + time only: an existing annotation claim (or a
          // previous import) keeps its provenance and ignore state.
          set: { location, reportedAt: new Date() },
        });
    },
    async listForEntities(entityRefs) {
      if (entityRefs.length === 0) return [];
      const rows = await db
        .select()
        .from(schema.backstageEntityLinks)
        .where(inArray(schema.backstageEntityLinks.entityRef, [...entityRefs]));
      return rows.map((row) => toRow(row));
    },
    async listAll() {
      const rows = await db.select().from(schema.backstageEntityLinks);
      return rows.map((row) => toRow(row));
    },
    async get({ entityRef, systemId }) {
      const [row] = await db
        .select()
        .from(schema.backstageEntityLinks)
        .where(
          and(
            eq(schema.backstageEntityLinks.entityRef, entityRef),
            eq(schema.backstageEntityLinks.systemId, systemId),
          ),
        );
      return row ? toRow(row) : undefined;
    },
    async setIgnored({ entityRef, systemId, ignoredBy, reason }) {
      await db
        .update(schema.backstageEntityLinks)
        .set({
          ignored: true,
          ignoredBy,
          ignoredAt: new Date(),
          ...(reason === undefined ? {} : { reason }),
        })
        .where(
          and(
            eq(schema.backstageEntityLinks.entityRef, entityRef),
            eq(schema.backstageEntityLinks.systemId, systemId),
          ),
        );
    },
    async clearIgnored({ entityRef, systemId }) {
      await db
        .update(schema.backstageEntityLinks)
        .set({ ignored: false, ignoredBy: null, ignoredAt: null, reason: null })
        .where(
          and(
            eq(schema.backstageEntityLinks.entityRef, entityRef),
            eq(schema.backstageEntityLinks.systemId, systemId),
          ),
        );
    },
    async removeForSystem(systemId) {
      await db
        .delete(schema.backstageSystemOwners)
        .where(eq(schema.backstageSystemOwners.systemId, systemId));
      const removed = await db
        .delete(schema.backstageEntityLinks)
        .where(eq(schema.backstageEntityLinks.systemId, systemId))
        .returning({ entityRef: schema.backstageEntityLinks.entityRef });
      return removed.length;
    },
  };
}
