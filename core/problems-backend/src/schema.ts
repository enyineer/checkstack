import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type {
  ProblemEventType,
  ProblemStory,
  ProblemMessage,
  ProblemSeverity,
  ProblemState,
} from "@checkstack/problems-common";

/**
 * What a timeline entry refers to: the linked object, or the mute that silences
 * the problem. `label` is the object's own name, so it is not part of `note`.
 */
export type ProblemEventRef =
  | { type: "link"; linkTypeId: string; objectId: string; label: string | null }
  | { type: "mute"; muteKind: string; muteId: string; label: string | null };

/**
 * One problem: a durable, permalinked record of one thing going wrong, keyed
 * by kind + key. ALL lifecycle state lives here (horizontal scale): any pod
 * may handle a report, a timer or a dispatch.
 *
 * At most one problem per (kind, key) is not closed (partial unique index);
 * a bad report within the flap lookback after close REOPENS the latest closed
 * one as `flapping` instead of creating a new row.
 */
export const problems = pgTable(
  "problems",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kindId: text("kind_id").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    key: jsonb("key").$type<Record<string, unknown>>().notNull(),
    /** Version of the kind's key schema `key` was stored at (migrated on read). */
    keyVersion: integer("key_version").notNull().default(1),
    /** The object id the kind's gate checks (system id, satellite id, ...). */
    gateId: text("gate_id").notNull(),
    systemId: text("system_id"),
    environmentId: text("environment_id"),
    state: text("state").$type<ProblemState>().notNull(),
    severity: text("severity").$type<ProblemSeverity>().notNull(),
    title: text("title").notNull(),
    summary: text("summary"),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull(),
    /**
     * The condition was already present when this problem opened (it predates
     * problem tracking, e.g. a check that was failing before the upgrade), so
     * `opened_at` is when it was FIRST SEEN, not when it started. Existing rows
     * default to false (they opened on a real start).
     */
    backfilled: boolean("backfilled").notNull().default(false),
    lastBadAt: timestamp("last_bad_at", { withTimezone: true }).notNull(),
    recoveringSince: timestamp("recovering_since", { withTimezone: true }),
    /** When it closes unless something bad arrives first. */
    closeAt: timestamp("close_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    flapCount: integer("flap_count").notNull().default(0),
    flapStartedAt: timestamp("flap_started_at", { withTimezone: true }),
    occurrence: integer("occurrence").notNull().default(1),
    recoveryMs: integer("recovery_ms").notNull(),
    /**
     * A fixed flap lookback (kind or source override); NULL = derived from R.
     * -1 = closed without a recovery, so the next failure is a new problem.
     */
    flapLookbackMs: integer("flap_lookback_ms"),
    evidenceAtOpen: jsonb("evidence_at_open").$type<Record<string, unknown>>().notNull(),
    evidenceAtClose: jsonb("evidence_at_close").$type<Record<string, unknown>>(),
    evidenceLatest: jsonb("evidence_latest").$type<Record<string, unknown>>().notNull(),
    /**
     * Version of the kind's evidence schema ALL three evidence columns are at.
     * A report at a newer version migrates the stored evidence forward first.
     */
    evidenceVersion: integer("evidence_version").notNull().default(1),
    /**
     * The plain-language story of the problem (see `ProblemStory`), written by
     * the owning kind and frozen like the evidence: at open, as latest (every
     * report) and at close. NULL for rows written before stories existed or by
     * a kind that sends none: the read side then builds a default story.
     * `story_latest.trend` is set by the platform (diffStories) on every write.
     */
    storyAtOpen: jsonb("story_at_open").$type<ProblemStory>(),
    storyLatest: jsonb("story_latest").$type<ProblemStory>(),
    storyAtClose: jsonb("story_at_close").$type<ProblemStory>(),
    /** observedAt of the newest applied report (last writer wins). */
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
    /** Set when the opening was silenced: nothing is sent for this problem until the mute ends. */
    mutedByKind: text("muted_by_kind"),
    mutedById: text("muted_by_id"),
    /** Whether people were told it started (opened or still-open sent). */
    openNotified: boolean("open_notified").notNull().default(false),
    /**
     * The severity people last heard of, set while a rise in severity is held
     * back by a mute. NULL when nothing is held back.
     */
    announcedSeverity: text("announced_severity").$type<ProblemSeverity>(),
    /**
     * The user handling the problem (set by a person or a plugin such as
     * on-call). Generic: problems knows nothing about who sets it. Cleared when
     * the user is deleted.
     */
    responderUserId: text("responder_user_id"),
    /** When a person (not a plugin) chose that responder. */
    responderPickedAt: timestamp("responder_picked_at", { withTimezone: true }),
    /** Last timeline / outbox sequence number used. */
    seq: integer("seq").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    activeKey: uniqueIndex("problems_active_key_uq")
      .on(t.kindId, t.dedupeKey)
      .where(sql`closed_at IS NULL`),
    keyHistory: index("problems_key_closed_idx").on(t.kindId, t.dedupeKey, t.closedAt),
    kindGate: index("problems_kind_gate_opened_idx").on(
      t.kindId,
      t.gateId,
      t.openedAt.desc(),
      t.id.desc(),
    ),
    system: index("problems_system_idx").on(t.systemId),
    closeAt: index("problems_close_at_idx").on(t.closeAt).where(sql`closed_at IS NULL`),
    closedAt: index("problems_closed_at_idx").on(t.closedAt),
    /** "Opened since" reads: the changed-since filter and recurring-problem windows. */
    openedAt: index("problems_opened_at_idx").on(t.openedAt),
    responder: index("problems_responder_idx").on(t.responderUserId).where(sql`responder_user_id IS NOT NULL`),
    muted: index("problems_muted_idx").on(t.mutedByKind, t.mutedById).where(sql`muted_by_kind IS NOT NULL`),
  }),
);

/** The timeline of a problem. */
export const problemEvents = pgTable(
  "problem_events",
  {
    problemId: uuid("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull(),
    type: text("type").$type<ProblemEventType>().notNull(),
    severity: text("severity").$type<ProblemSeverity>(),
    note: text("note"),
    /** The object the entry is about, named only to readers who may see it. */
    ref: jsonb("ref").$type<ProblemEventRef>(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.problemId, t.seq] }),
    /** "Escalated or flapped since" reads (the changed-since filter). */
    at: index("problem_events_at_idx").on(t.at),
  }),
);

/**
 * Transactional outbox: one row per significant lifecycle event (opened,
 * reopened, escalated, closed, ...), written in the SAME transaction as the
 * state change. The dispatcher claims rows with
 * `FOR UPDATE SKIP LOCKED` plus a lease, calls the kind's `notify` with the
 * idempotency key `problem:<id>:<seq>` and stamps `dispatched_at`.
 */
export const problemOutbox = pgTable(
  "problem_outbox",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    problemId: uuid("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    /** The timeline event this row carries to link hooks (incident timelines). */
    eventType: text("event_type").$type<ProblemEventType>().notNull(),
    /** The message the kind should send, or NULL when silenced (mute, flap). */
    message: text("message").$type<ProblemMessage>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    claimedUntil: timestamp("claimed_until", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(0),
    /**
     * When the row's trigger was announced (automations, on-call paging). Kept
     * apart from `dispatched_at`: a slow or failing notification must neither
     * hold up nor lose a page.
     */
    triggerEmittedAt: timestamp("trigger_emitted_at", { withTimezone: true }),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
    lastError: text("last_error"),
  },
  (t) => ({
    problemSeq: uniqueIndex("problem_outbox_problem_seq_uq").on(t.problemId, t.seq),
    pending: index("problem_outbox_pending_idx").on(t.id).where(sql`dispatched_at IS NULL`),
  }),
);

/** Objects other plugins linked to a problem (incidents, upstream problems). */
export const problemLinks = pgTable(
  "problem_links",
  {
    problemId: uuid("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    linkTypeId: text("link_type_id").notNull(),
    objectId: text("object_id").notNull(),
    label: text("label"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.problemId, t.linkTypeId, t.objectId] }),
    object: index("problem_links_object_idx").on(t.linkTypeId, t.objectId),
  }),
);

/**
 * Source event ids already applied per (kind, key): a redelivered job with
 * the same `sourceEventId` is a no-op. Swept after a week.
 */
export const problemSourceEvents = pgTable(
  "problem_source_events",
  {
    kindId: text("kind_id").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    sourceEventId: text("source_event_id").notNull(),
    problemId: uuid("problem_id"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.kindId, t.dedupeKey, t.sourceEventId] }),
    received: index("problem_source_events_received_idx").on(t.receivedAt),
  }),
);
