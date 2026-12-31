import {
  bigint,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

/**
 * Findability telemetry: aggregate daily counters, nothing per user. One row
 * per (UTC day, metric, route id, bucket); every ingest adds to `count` and
 * `total_ms` with an atomic upsert, so N pods write the same rows safely.
 * `bucket` is a normalized search term (only when the admin keeps terms), a
 * coarse not-found path pattern, or empty. Rows older than the retention
 * window are deleted by an hourly sweep. The PK's leading `day` column serves
 * the report's range scan and the sweep's delete.
 */
export const findabilityDaily = pgTable(
  "findability_daily",
  {
    day: date("day", { mode: "string" }).notNull(),
    metric: text("metric").notNull(),
    routeId: text("route_id").notNull(),
    bucket: text("bucket").notNull(),
    count: integer("count").notNull().default(0),
    totalMs: bigint("total_ms", { mode: "number" }).notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.metric, t.routeId, t.bucket] })],
);

/**
 * A user's Starred (`kind = 'star'`) and Recent (`kind = 'recent'`) items.
 * `key` is the stable `navTargetKey` of `target`, so starring or visiting the
 * same thing twice updates one row. Recent rows are pruned to `RECENT_LIMIT`
 * per user in the same transaction that records a visit.
 */
export const userNavItem = pgTable(
  "user_nav_item",
  {
    userId: text("user_id").notNull(), // References user from auth system
    kind: text("kind").notNull(), // 'star' | 'recent'
    key: text("key").notNull(),
    target: jsonb("target").notNull(), // NavTarget, validated on read
    label: text("label").notNull(),
    position: integer("position").notNull().default(0),
    visitedAt: timestamp("visited_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.kind, t.key] }),
    index("user_nav_item_user_kind_visited_idx").on(
      t.userId,
      t.kind,
      t.visitedAt.desc(),
    ),
  ],
);

/** A user's navigation preferences (one row per user). */
export const userNavPreference = pgTable("user_nav_preference", {
  userId: text("user_id").primaryKey(), // References user from auth system
  defaultEnvironmentId: text("default_environment_id"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});
