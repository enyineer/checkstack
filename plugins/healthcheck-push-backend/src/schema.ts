import { sql } from "drizzle-orm";
import {
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * One row per push endpoint: an assignment slice (configuration x system x
 * environment) that a job pings. The ping token is NEVER stored: only its
 * SHA-256 hash, behind a unique index, so a ping resolves its slice with one
 * indexed lookup and a database read cannot reveal a usable token.
 *
 * Scale (state-and-scale): all state is here, in Postgres, so every pod reads
 * the same answer. Missed-window detection claims a row with a single atomic
 * UPDATE keyed on `missed_for IS DISTINCT FROM next_deadline` and the database
 * clock, so any number of sweepers across pods produce exactly one missed run
 * per deadline.
 */
export const pushEndpoints = pgTable(
  "push_endpoints",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    configurationId: text("configuration_id").notNull(),
    systemId: text("system_id").notNull(),
    /** null = the env-less slice. */
    environmentId: text("environment_id"),
    /** sha256 hex of the token. Unique + indexed: the ping lookup key. */
    tokenHash: text("token_hash").notNull(),
    tokenCreatedAt: timestamp("token_created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** The last accepted ping, finish or fail (a start ping does not count). */
    lastPingAt: timestamp("last_ping_at", { withTimezone: true }),
    /** `ok` or `fail`, as reported by the last finish ping. */
    lastPingStatus: text("last_ping_status"),
    /** The last finish ping as the collector reads it (the observation). */
    lastPing: jsonb("last_ping").$type<Record<string, unknown>>(),
    /** Set by a `/start` ping, cleared by the finish ping. */
    lastStartAt: timestamp("last_start_at", { withTimezone: true }),
    /** When the next ping is due at the latest (grace period included). */
    nextDeadline: timestamp("next_deadline", { withTimezone: true }),
    /**
     * The `next_deadline` a missed run was already recorded for. A deadline is
     * "open" while `missed_for IS DISTINCT FROM next_deadline`.
     */
    missedFor: timestamp("missed_for", { withTimezone: true }),
    /**
     * When the sweeper claimed `missed_for`. A claim not followed by an advance
     * within the lease (the pod died between claiming and recording) is
     * reclaimed; the run's idempotency key makes the retry safe.
     */
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("push_endpoints_token_hash_uq").on(table.tokenHash),
    // One endpoint per slice; the env-less slice (NULL) counts as one value.
    uniqueIndex("push_endpoints_slice_uq").on(
      table.configurationId,
      table.systemId,
      sql`coalesce(${table.environmentId}, '')`,
    ),
    // The sweeper's range scan over rows that have a deadline.
    index("push_endpoints_deadline_idx")
      .on(table.nextDeadline)
      .where(sql`${table.nextDeadline} IS NOT NULL`),
  ],
);

export type PushEndpointRow = typeof pushEndpoints.$inferSelect;
