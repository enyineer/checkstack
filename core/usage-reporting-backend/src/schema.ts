import {
  bigint,
  date,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

/**
 * The consent and report state: exactly ONE row (`id = 'singleton'`), shared
 * by every pod. `level` is NULL until an admin has decided; the installation
 * id is a random UUID generated once on first use and never derived from
 * anything. `last_report_payload` keeps the last report sent (or attempted)
 * so an admin can see exactly what left the instance.
 */
export const usageReportingState = pgTable("usage_reporting_state", {
  id: text("id").primaryKey().default("singleton"),
  level: text("level"), // 'off' | 'basic' | 'usage' | 'errors'; NULL = undecided
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  acknowledgedSchemaVersion: integer("acknowledged_schema_version"),
  declinedAtMajor: integer("declined_at_major"),
  installationId: text("installation_id").notNull(),
  lastReportAt: timestamp("last_report_at", { withTimezone: true }),
  lastReportPayload: jsonb("last_report_payload"),
  lastReportStatus: text("last_report_status"),
});

/**
 * Daily feature and page-view counters, keyed (UTC day, key). Keys come from
 * closed vocabularies (see `counter-keys.ts`), never from user strings. Every
 * ingest adds to `count` with an atomic upsert, so N pods write the same rows
 * safely. Rows are deleted once reported and pruned after 7 days regardless.
 */
export const usageCounterDaily = pgTable(
  "usage_counter_daily",
  {
    day: date("day", { mode: "string" }).notNull(),
    key: text("key").notNull(),
    count: bigint("count", { mode: "number" }).notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.key] })],
);

/**
 * Daily error fingerprints (errors level only). A fingerprint is the error
 * class plus a hash of the top in-repo code location: never a message or a
 * stack trace.
 */
export const usageErrorDaily = pgTable(
  "usage_error_daily",
  {
    day: date("day", { mode: "string" }).notNull(),
    kind: text("kind").notNull(), // 'backend' | 'frontend'
    errorClass: text("error_class").notNull(),
    locationHash: text("location_hash").notNull(),
    pluginId: text("plugin_id").notNull(),
    count: bigint("count", { mode: "number" }).notNull().default(0),
  },
  (t) => [
    primaryKey({
      columns: [t.day, t.kind, t.errorClass, t.locationHash, t.pluginId],
    }),
  ],
);
