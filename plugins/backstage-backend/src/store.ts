import { and, eq, inArray } from "drizzle-orm";

import type { SafeDatabase } from "@checkstack/backend-api";

import * as schema from "./schema";
import type { BackstageLinkRow } from "./service";

/** The persistence of the Backstage component-to-system links + ignore list. */
export interface BackstageLinkStore {
  /** Insert or refresh a reported annotation link (never un-ignores it). */
  upsert(args: { entityRef: string; systemId: string; location: string }): Promise<void>;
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
  /** Drop every link (ignored or not) pointing at a deleted catalog system. */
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

export function createBackstageLinkStore({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): BackstageLinkStore {
  return {
    async upsert({ entityRef, systemId, location }) {
      await db
        .insert(schema.backstageEntityLinks)
        .values({ entityRef, systemId, location, provenance: "annotation" })
        .onConflictDoUpdate({
          target: [schema.backstageEntityLinks.entityRef, schema.backstageEntityLinks.systemId],
          // Refresh the location + time; an annotation claim wins over an
          // imported row. Never touch `ignored`, so a report cannot resurrect a
          // rejected claim.
          set: { location, reportedAt: new Date(), provenance: "annotation" },
        });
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
      const removed = await db
        .delete(schema.backstageEntityLinks)
        .where(eq(schema.backstageEntityLinks.systemId, systemId))
        .returning({ entityRef: schema.backstageEntityLinks.entityRef });
      return removed.length;
    },
  };
}
