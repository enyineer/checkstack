import {
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import type { WallLinkScope } from "@checkstack/triage-common";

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

/**
 * Wall links (04 K3): revocable, read-only, anonymous kiosk URLs for Home.
 * Only a SHA-256 hash of the secret is stored. The scope is FROZEN at
 * creation (bounded by what the creator could see then).
 *
 * The read rate limit is a fixed one-minute window counted ON THE ROW
 * (`rate_window_start`, `rate_window_count`) with one atomic UPDATE per read,
 * so the limit holds across every pod (state-and-scale: never pod-local), and
 * the same statement records `last_used_at`.
 */
export const triageWallLinks = pgTable(
  "triage_wall_links",
  {
    id: uuid("id").primaryKey(),
    name: text("name").notNull(),
    /** Display prefix (`ckwall_` + the first characters of the id). */
    prefix: text("prefix").notNull(),
    tokenHash: text("token_hash").notNull(),
    view: text("view").notNull().default("home"),
    scope: jsonb("scope").$type<WallLinkScope>().notNull(),
    environmentId: text("environment_id"),
    createdByUserId: text("created_by_user_id").notNull(),
    /** Display name snapshot, so the list needs no user lookup. */
    createdByName: text("created_by_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    rateWindowStart: timestamp("rate_window_start", { withTimezone: true }),
    rateWindowCount: integer("rate_window_count").notNull().default(0),
  },
  (t) => ({
    creatorIdx: index("triage_wall_links_creator_idx").on(t.createdByUserId),
  }),
);

/**
 * Per-client-address count of `unavailable` answers on the public wall-link
 * endpoint, in fixed one-minute windows. One row per address hash, bumped by
 * a single atomic upsert, so the limit holds across every pod (never pod
 * memory). Only a SHA-256 hash of the address is stored. Rows of past
 * windows are purged by the periodic sweep.
 */
export const triageWallLinkProbes = pgTable(
  "triage_wall_link_probes",
  {
    clientHash: text("client_hash").primaryKey(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => ({
    windowIdx: index("triage_wall_link_probes_window_idx").on(t.windowStart),
  }),
);

/**
 * A user's Home preferences (the triage scope, hidden Home sections and last visit), one row per user so the
 * choice follows them across browsers and devices. The column is nullable:
 * NULL means "never chosen" (Home shows its defaults), and the API reports
 * `saved: false` so a client can import a legacy localStorage choice once.
 */
export const triageHomePreferences = pgTable("triage_home_preferences", {
  userId: text("user_id").primaryKey(),
  scope: text("scope"),
  /** Lower-band Home sections the user hid (ids). Top-band ids are ignored on read. */
  hiddenSections: jsonb("hidden_sections")
    .$type<string[]>()
    .notNull()
    .default([]),
  /** When the user last opened Home (stamped server side). */
  lastVisitAt: timestamp("last_visit_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
