import {
  boolean,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

/**
 * The persisted component-to-system links a Backstage host reported, plus the
 * audited ignore list (plan v2, decision 8).
 *
 * One row per `(entityRef, systemId)`. `ignored` is the deny list: a rejected
 * annotation link is recorded here and checked before the link is re-applied, so
 * it does not silently re-appear on the next catalog sync. `ignoredBy` /
 * `ignoredAt` are the audit trail. Lives in the shared database, so every pod
 * agrees.
 */
export const backstageEntityLinks = pgTable(
  "backstage_entity_links",
  {
    entityRef: text("entity_ref").notNull(),
    systemId: text("system_id").notNull(),
    location: text("location").notNull(),
    provenance: text("provenance").notNull().default("annotation"),
    ignored: boolean("ignored").notNull().default(false),
    ignoredBy: text("ignored_by"),
    ignoredAt: timestamp("ignored_at", { withTimezone: true }),
    reason: text("reason"),
    reportedAt: timestamp("reported_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.entityRef, t.systemId] }),
  }),
);
