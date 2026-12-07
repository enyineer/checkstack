import {
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

/**
 * Shared, per-system acknowledgement (PLAN.md M9). UI-only: it changes no
 * notification. `fingerprint` is the system's escalation descriptor at ack
 * time; the ack stops applying (and is deleted) when the system escalates, and
 * is deleted once the system has no issue left.
 */
export const triageAcknowledgements = pgTable("triage_acknowledgements", {
  systemId: text("system_id").primaryKey(),
  ackedByUserId: text("acked_by_user_id").notNull(),
  /** Display name snapshot, so reads need no user lookup. */
  ackedByName: text("acked_by_name").notNull(),
  ackedAt: timestamp("acked_at", { withTimezone: true }).notNull().defaultNow(),
  fingerprint: text("fingerprint").notNull(),
  note: text("note"),
});

/**
 * Personal snooze of a system on the caller's own Home. Re-surfaces early when
 * the system escalates past `fingerprint`; expired rows are purged on read.
 */
export const triageSnoozes = pgTable(
  "triage_snoozes",
  {
    userId: text("user_id").notNull(),
    systemId: text("system_id").notNull(),
    until: timestamp("until", { withTimezone: true }).notNull(),
    fingerprint: text("fingerprint").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.userId, t.systemId] }),
    untilIdx: index("triage_snoozes_until_idx").on(t.until),
  }),
);
